import { getQueueToken } from '@nestjs/bullmq';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { ILike, MoreThan } from 'typeorm';

import { List, ListMediaItem, ListStatus } from 'src/entities';
import { CsvParserService } from 'src/modules/csv-parser/csv-parser.service';
import { ListMediaItemService } from 'src/modules/list-media-item/list-media-item.service';
import { TranslationService } from 'src/modules/translation/translation.service';

import { ListService } from './list.service';
import {
  LIST_PROCESSING_JOB,
  LIST_PROCESSING_JOB_LOST_ERROR,
  LIST_PROCESSING_QUEUE,
} from './const/list-processing-queue';

const mockListRepository = () => ({
  create: jest.fn(),
  save: jest.fn(),
  find: jest.fn(),
  findOne: jest.fn(),
  findAndCount: jest.fn(),
  delete: jest.fn(),
  update: jest.fn(),
});

const mockListProcessingQueue = () => ({
  add: jest.fn(),
  getJob: jest.fn(),
});

const mockListMediaItemsRepository = () => ({
  delete: jest.fn(),
});

const mockCsvParserService = () => ({
  parseAndValidate: jest.fn(),
});

const mockListMediaItemService = () => ({
  add: jest.fn(),
});

const makeList = (overrides: Partial<List> = {}): List =>
  ({
    id: 'list-uuid',
    name: 'Test List',
    userId: 'user-uuid',
    status: ListStatus.COMPLETED,
    totalItems: 10,
    errorMessage: null,
    createdAt: new Date(),
    ...overrides,
  }) as List;

const makeUploadedFile = (content = 'csv content') =>
  ({ buffer: Buffer.from(content, 'utf-8') }) as Express.Multer.File;

const makeUser = (overrides = {}) => ({
  id: 'user-uuid',
  language: 'en-US',
  ...overrides,
});

describe('ListService', () => {
  let service: ListService;
  let listRepository: ReturnType<typeof mockListRepository>;
  let listMediaItemsRepository: ReturnType<typeof mockListMediaItemsRepository>;
  let csvParserService: ReturnType<typeof mockCsvParserService>;
  let listMediaItemService: ReturnType<typeof mockListMediaItemService>;
  let listProcessingQueue: ReturnType<typeof mockListProcessingQueue>;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ListService,
        {
          provide: TranslationService,
          useValue: { t: jest.fn((key: string) => key) },
        },
        { provide: getRepositoryToken(List), useFactory: mockListRepository },
        {
          provide: getRepositoryToken(ListMediaItem),
          useFactory: mockListMediaItemsRepository,
        },
        { provide: CsvParserService, useFactory: mockCsvParserService },
        { provide: ListMediaItemService, useFactory: mockListMediaItemService },
        {
          provide: getQueueToken(LIST_PROCESSING_QUEUE),
          useFactory: mockListProcessingQueue,
        },
      ],
    }).compile();

    service = module.get(ListService);
    listRepository = module.get(getRepositoryToken(List));
    listMediaItemsRepository = module.get(getRepositoryToken(ListMediaItem));
    csvParserService = module.get(CsvParserService);
    listMediaItemService = module.get(ListMediaItemService);
    listProcessingQueue = module.get(getQueueToken(LIST_PROCESSING_QUEUE));
  });

  afterEach(() => jest.clearAllMocks());

  describe('create', () => {
    it('should parse the uploaded CSV, save list with non-episode count and enqueue rows', async () => {
      const rows = [
        { Const: 'tt1', Title: 'Title 1', 'Title Type': 'Movie' },
        { Const: 'tt2', Title: 'Title 2', 'Title Type': 'tvEpisode' },
        { Const: 'tt3', Title: 'Title 3', 'Title Type': 'TV Series' },
      ];
      const list = makeList({ status: ListStatus.PROCESSING, totalItems: 2 });
      csvParserService.parseAndValidate.mockResolvedValue(rows as never);
      listRepository.create.mockReturnValue(list);
      listRepository.save.mockResolvedValue(list);

      const result = await service.create(
        { name: 'List' },
        makeUploadedFile(),
        makeUser() as never,
      );

      expect(csvParserService.parseAndValidate).toHaveBeenCalledWith(
        'csv content',
        expect.any(Function),
      );
      expect(listRepository.create).toHaveBeenCalledWith({
        name: 'List',
        userId: 'user-uuid',
        totalItems: 2,
      });
      expect(listProcessingQueue.add).toHaveBeenCalledWith(
        LIST_PROCESSING_JOB,
        { listId: list.id, rows: [rows[0], rows[2]] },
        { jobId: list.id },
      );
      expect(result).toBe(list);
    });

    it('should not create a list when the CSV is invalid', async () => {
      csvParserService.parseAndValidate.mockRejectedValue(
        new BadRequestException('Validation failed'),
      );

      await expect(
        service.create(
          { name: 'List' },
          makeUploadedFile(),
          makeUser() as never,
        ),
      ).rejects.toThrow(BadRequestException);

      expect(listRepository.save).not.toHaveBeenCalled();
      expect(listProcessingQueue.add).not.toHaveBeenCalled();
    });
  });

  describe('onApplicationBootstrap', () => {
    it('should mark processing lists without a queued job as failed', async () => {
      listRepository.find.mockResolvedValue([
        { id: 'list-1' },
        { id: 'list-2' },
      ] as never);
      listProcessingQueue.getJob.mockImplementation((jobId: string) =>
        Promise.resolve(jobId === 'list-1' ? { id: jobId } : undefined),
      );

      await service.onApplicationBootstrap();

      expect(listRepository.find).toHaveBeenCalledWith({
        select: ['id'],
        where: { status: ListStatus.PROCESSING },
      });
      expect(listRepository.update).toHaveBeenCalledTimes(1);
      expect(listRepository.update).toHaveBeenCalledWith('list-2', {
        status: ListStatus.FAILED,
        errorMessage: LIST_PROCESSING_JOB_LOST_ERROR,
      });
      expect(listProcessingQueue.add).not.toHaveBeenCalled();
    });

    it('should do nothing when no list is processing', async () => {
      listRepository.find.mockResolvedValue([]);

      await service.onApplicationBootstrap();

      expect(listProcessingQueue.getJob).not.toHaveBeenCalled();
      expect(listRepository.update).not.toHaveBeenCalled();
    });
  });

  describe('processList', () => {
    it('should reset list items and add each row', async () => {
      const list = makeList({ status: ListStatus.PROCESSING });
      const rows = [
        { Const: 'tt1', Title: 'Title 1', 'Title Type': 'Movie' },
        { Const: 'tt3', Title: 'Title 3', 'Title Type': 'TV Series' },
      ];
      listRepository.findOne.mockResolvedValue(list);

      await service.processList(list.id, rows as never);

      expect(listMediaItemsRepository.delete).toHaveBeenCalledWith({
        listId: list.id,
      });
      expect(listMediaItemService.add).toHaveBeenCalledTimes(2);
      expect(listMediaItemService.add).toHaveBeenCalledWith(
        list.id,
        rows[0],
        0,
      );
      expect(listMediaItemService.add).toHaveBeenCalledWith(
        list.id,
        rows[1],
        1,
      );
    });

    it('should set list status to COMPLETED via update after processing', async () => {
      const list = makeList({ status: ListStatus.PROCESSING });
      listRepository.findOne.mockResolvedValue(list);

      await service.processList(list.id, []);

      expect(listRepository.update).toHaveBeenCalledTimes(1);
      expect(listRepository.update).toHaveBeenCalledWith(list.id, {
        status: ListStatus.COMPLETED,
      });
      expect(listRepository.save).not.toHaveBeenCalled();
    });

    it('should skip processing when list no longer exists', async () => {
      listRepository.findOne.mockResolvedValue(null);

      await service.processList('deleted-list', []);

      expect(listMediaItemService.add).not.toHaveBeenCalled();
      expect(listRepository.update).not.toHaveBeenCalled();
    });

    it('should rethrow item errors for retry', async () => {
      const error = new Error('TMDB unavailable');
      listRepository.findOne.mockResolvedValue(makeList());
      listMediaItemService.add.mockRejectedValue(error);

      await expect(
        service.processList('list-uuid', [{ Const: 'tt1' }] as never),
      ).rejects.toBe(error);
      expect(listRepository.update).not.toHaveBeenCalled();
    });
  });

  describe('markProcessingFailed', () => {
    it('should set status to FAILED with error message', async () => {
      await service.markProcessingFailed('list-uuid', 'Download failed');

      expect(listRepository.update).toHaveBeenCalledWith('list-uuid', {
        status: ListStatus.FAILED,
        errorMessage: 'Download failed',
      });
    });
  });

  describe('findAll', () => {
    it('should return paginated lists', async () => {
      const lists = [makeList(), makeList({ id: 'list-uuid-2' })];
      listRepository.findAndCount.mockResolvedValue([lists, 2]);

      const result = await service.findAll({ page: 1, limit: 10 }, 'user-uuid');

      expect(listRepository.findAndCount).toHaveBeenCalledWith({
        where: { userId: 'user-uuid' },
        skip: 0,
        take: 10,
        order: { createdAt: 'DESC' },
      });
      expect(result).toEqual({
        results: lists,
        totalPages: 1,
        page: 1,
        totalResults: 2,
      });
    });

    it('should filter by name using ILike and calculate totalPages correctly', async () => {
      listRepository.findAndCount.mockResolvedValue([[], 25]);

      const result = await service.findAll(
        { name: 'test', page: 1, limit: 10 },
        'user-uuid',
      );

      expect(listRepository.findAndCount).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { userId: 'user-uuid', name: ILike('%test%') },
        }),
      );
      expect(result.totalPages).toBe(3);
    });
  });

  describe('findCompletedListSummaries', () => {
    it('should return names and item counts of all completed lists', async () => {
      const summaries = [{ name: 'Watched', totalItems: 3 }];
      listRepository.find.mockResolvedValue(summaries as never);

      const result = await service.findCompletedListSummaries('user-uuid');

      expect(listRepository.find).toHaveBeenCalledWith({
        select: ['name', 'totalItems'],
        where: { userId: 'user-uuid', status: ListStatus.COMPLETED },
        order: { createdAt: 'DESC' },
      });
      expect(result).toBe(summaries);
    });
  });

  describe('findOne', () => {
    it('should return list if found', async () => {
      const list = makeList();
      listRepository.findOne.mockResolvedValue(list);

      const result = await service.findOne('list-uuid', 'user-uuid');

      expect(listRepository.findOne).toHaveBeenCalledWith({
        where: { id: 'list-uuid', userId: 'user-uuid' },
      });
      expect(result).toBe(list);
    });

    it('should throw NotFoundException if list not found', async () => {
      listRepository.findOne.mockResolvedValue(null as never);

      await expect(service.findOne('list-uuid', 'user-uuid')).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe('delete', () => {
    it('should remove list', async () => {
      const list = makeList();
      listRepository.findOne.mockResolvedValue(list);
      listRepository.delete.mockResolvedValue(list);

      await service.delete('list-uuid', 'user-uuid');

      expect(listRepository.delete).toHaveBeenCalledWith(list.id);
    });
  });

  describe('checkListStatus', () => {
    it.each([
      ['still processing', ListStatus.PROCESSING],
      ['processing failed', ListStatus.FAILED],
    ])('should throw BadRequestException when list is %s', (_label, status) => {
      expect(() => service.checkListStatus(makeList({ status }))).toThrow(
        BadRequestException,
      );
    });

    it('should not throw for a completed list', () => {
      expect(() => service.checkListStatus(makeList())).not.toThrow();
    });
  });

  describe('deleteFailedLists', () => {
    const makeFailedLists = (count: number, startId = 1) =>
      Array.from({ length: count }, (_, i) => ({
        id: `list-${String(startId + i).padStart(3, '0')}`,
        name: `List ${startId + i}`,
        status: ListStatus.FAILED,
      }));

    it('should page through failed lists by id cursor', async () => {
      const batch1 = makeFailedLists(20);
      const batch2 = makeFailedLists(15, 21);

      listRepository.find
        .mockResolvedValueOnce(batch1 as never)
        .mockResolvedValueOnce(batch2 as never);
      listRepository.delete.mockResolvedValue({} as never);

      await service.deleteFailedLists();

      expect(listRepository.find).toHaveBeenCalledTimes(2);
      expect(listRepository.find).toHaveBeenNthCalledWith(1, {
        where: { status: ListStatus.FAILED },
        order: { id: 'ASC' },
        take: 20,
      });
      expect(listRepository.find).toHaveBeenNthCalledWith(2, {
        where: { status: ListStatus.FAILED, id: MoreThan('list-020') },
        order: { id: 'ASC' },
        take: 20,
      });
      expect(listRepository.delete).toHaveBeenCalledTimes(35);
    });

    it('should do nothing if there are no failed lists', async () => {
      listRepository.find.mockResolvedValueOnce([]);

      await service.deleteFailedLists();

      expect(listRepository.find).toHaveBeenCalledTimes(1);
      expect(listRepository.delete).not.toHaveBeenCalled();
    });

    it('should continue processing remaining lists if some deletions fail', async () => {
      listRepository.find.mockResolvedValueOnce(makeFailedLists(5) as never);
      listRepository.delete.mockImplementation((id: string) =>
        id === 'list-002'
          ? Promise.reject(new Error('fail'))
          : Promise.resolve({}),
      );

      await expect(service.deleteFailedLists()).resolves.toBeUndefined();

      expect(listRepository.delete).toHaveBeenCalledTimes(5);
    });
  });
});
