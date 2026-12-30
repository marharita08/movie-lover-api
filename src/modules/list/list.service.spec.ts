import { getQueueToken } from '@nestjs/bullmq';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { In } from 'typeorm';

import { TranslationKeys } from 'src/const/translations/keys';
import { List, ListMediaItem, ListStatus } from 'src/entities';
import { CsvParserService } from 'src/modules/csv-parser/csv-parser.service';
import { ListMediaItemService } from 'src/modules/list-media-item/list-media-item.service';
import { TranslationService } from 'src/modules/translation/translation.service';

import { TASTE_PROFILE_QUEUE } from '../profile/const/taste-profile-queue';

import { IMDBRow } from './dto';
import { ListService } from './list.service';
import {
  LIST_PROCESSING_JOB,
  LIST_PROCESSING_QUEUE,
} from './const/list-processing-queue';

describe('ListService', () => {
  let service: ListService;

  const listId = 'list-1';
  const userId = 'user-1';
  const list = {
    id: listId,
    userId,
    name: 'Old name',
    status: ListStatus.COMPLETED,
    errorMessage: null,
  };
  const file = { buffer: Buffer.from('csv') } as Express.Multer.File;
  const toRow = (id: string, rating?: string): IMDBRow => ({
    Const: id,
    Title: id,
    Genres: 'Drama',
    'Your Rating': rating,
  });

  const listRepository = {
    findOne: jest.fn(),
    update: jest.fn(),
  };
  const listMediaItemsRepository = {
    find: jest.fn(),
    countBy: jest.fn(),
    delete: jest.fn(),
  };
  const processingQueue = { add: jest.fn() };
  const tasteProfileQueue = { add: jest.fn() };
  const csvParserService = { parseAndValidate: jest.fn() };
  const listMediaItemService = { add: jest.fn(), update: jest.fn() };

  beforeEach(async () => {
    jest.resetAllMocks();
    listRepository.findOne.mockResolvedValue(list);
    listRepository.update.mockResolvedValue({ affected: 1 });
    csvParserService.parseAndValidate.mockResolvedValue([toRow('tt1')]);

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ListService,
        { provide: getRepositoryToken(List), useValue: listRepository },
        {
          provide: getRepositoryToken(ListMediaItem),
          useValue: listMediaItemsRepository,
        },
        {
          provide: getQueueToken(LIST_PROCESSING_QUEUE),
          useValue: processingQueue,
        },
        {
          provide: getQueueToken(TASTE_PROFILE_QUEUE),
          useValue: tasteProfileQueue,
        },
        { provide: CsvParserService, useValue: csvParserService },
        { provide: ListMediaItemService, useValue: listMediaItemService },
        { provide: TranslationService, useValue: { t: (key: string) => key } },
      ],
    }).compile();

    service = module.get(ListService);
  });

  describe('update', () => {
    it('should reject a request without a name and a file', async () => {
      await expect(
        service.update(listId, {}, undefined, userId),
      ).rejects.toThrow(TranslationKeys.ERROR_LIST_UPDATE_EMPTY);
    });

    it('should reject a list that does not belong to the user', async () => {
      listRepository.findOne.mockResolvedValue(null);

      await expect(
        service.update(listId, { name: 'New' }, file, 'other'),
      ).rejects.toThrow(NotFoundException);
      expect(listRepository.update).not.toHaveBeenCalled();
    });

    it('should rename without processing and refresh the taste profile', async () => {
      await service.update(listId, { name: 'New' }, undefined, userId);

      expect(listRepository.update).toHaveBeenCalledWith(listId, {
        name: 'New',
      });
      expect(processingQueue.add).not.toHaveBeenCalled();
      expect(tasteProfileQueue.add).toHaveBeenCalledTimes(1);
    });

    it.each([
      [{}, 'Old name'],
      [{ name: 'New' }, 'New'],
    ])('should queue the file rows with dto %j', async (dto, name) => {
      csvParserService.parseAndValidate.mockResolvedValue([
        toRow('tt1'),
        { ...toRow('tt2'), 'Title Type': 'TV Episode' },
      ]);

      await service.update(listId, dto, file, userId);

      expect(listRepository.update).toHaveBeenCalledWith(
        expect.objectContaining({ id: listId }),
        { name, status: ListStatus.PROCESSING, errorMessage: null },
      );
      expect(processingQueue.add).toHaveBeenCalledWith(
        LIST_PROCESSING_JOB,
        { listId, rows: [toRow('tt1')] },
        { jobId: listId },
      );
    });

    it('should reject a file that has only episodes', async () => {
      csvParserService.parseAndValidate.mockResolvedValue([
        { ...toRow('tt1'), 'Title Type': 'TV Episode' },
      ]);

      await expect(service.update(listId, {}, file, userId)).rejects.toThrow(
        TranslationKeys.ERROR_LIST_FILE_NO_TITLES,
      );
      expect(listRepository.update).not.toHaveBeenCalled();
      expect(processingQueue.add).not.toHaveBeenCalled();
    });

    it('should reject a file while the list is processing', async () => {
      listRepository.update.mockResolvedValue({ affected: 0 });

      await expect(service.update(listId, {}, file, userId)).rejects.toThrow(
        BadRequestException,
      );
      expect(processingQueue.add).not.toHaveBeenCalled();
    });

    it('should restore the list when queueing fails', async () => {
      processingQueue.add.mockRejectedValue(new Error('redis down'));

      await expect(
        service.update(listId, { name: 'New' }, file, userId),
      ).rejects.toThrow('redis down');
      expect(listRepository.update).toHaveBeenLastCalledWith(listId, {
        name: 'Old name',
        status: ListStatus.COMPLETED,
        errorMessage: null,
      });
    });
  });

  describe('processList', () => {
    it('should add, update and remove items to match the file', async () => {
      listMediaItemsRepository.find.mockResolvedValue([
        { id: 'item-1', mediaItem: { imdbId: 'tt1' } },
        { id: 'item-2', mediaItem: { imdbId: 'tt2' } },
      ]);
      listMediaItemsRepository.countBy.mockResolvedValue(2);
      const rows = [toRow('tt3', '10'), toRow('tt2', '9')];

      await service.processList(listId, rows);

      expect(listMediaItemService.add.mock.calls).toEqual([
        [listId, rows[0], 0],
      ]);
      expect(listMediaItemService.update.mock.calls).toEqual([
        ['item-2', rows[1], 1],
      ]);
      expect(listMediaItemsRepository.delete.mock.calls).toEqual([
        [{ id: In(['item-1']) }],
      ]);
      expect(listRepository.update).toHaveBeenCalledWith(listId, {
        status: ListStatus.COMPLETED,
        totalItems: 2,
      });
    });

    it('should not remove items when updating fails', async () => {
      listMediaItemsRepository.find.mockResolvedValue([
        { id: 'item-1', mediaItem: { imdbId: 'tt1' } },
        { id: 'item-2', mediaItem: { imdbId: 'tt2' } },
      ]);
      listMediaItemService.update.mockRejectedValue(new Error('db down'));

      await expect(service.processList(listId, [toRow('tt2')])).rejects.toThrow(
        'db down',
      );
      expect(listMediaItemsRepository.delete).not.toHaveBeenCalled();
    });

    it('should keep file positions for an empty list', async () => {
      listMediaItemsRepository.find.mockResolvedValue([]);

      await service.processList(listId, [toRow('tt1'), toRow('tt2')]);

      expect(
        listMediaItemService.add.mock.calls.map((call: unknown[]) => call[2]),
      ).toEqual([0, 1]);
      expect(listMediaItemsRepository.delete).not.toHaveBeenCalled();
    });
  });

  describe('markProcessingFailed', () => {
    it('should mark an empty list as failed', async () => {
      listMediaItemsRepository.countBy.mockResolvedValue(0);

      await service.markProcessingFailed(listId, 'boom');

      expect(listRepository.update).toHaveBeenCalledWith(listId, {
        status: ListStatus.FAILED,
        errorMessage: 'boom',
      });
    });

    it('should keep a list with items completed', async () => {
      listMediaItemsRepository.countBy.mockResolvedValue(5);

      await service.markProcessingFailed(listId, 'boom');

      expect(listRepository.update).toHaveBeenCalledWith(listId, {
        status: ListStatus.COMPLETED,
        totalItems: 5,
        errorMessage: 'boom',
      });
    });
  });
});
