import { getQueueToken } from '@nestjs/bullmq';
import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { UnrecoverableError } from 'bullmq';
import { ILike, MoreThan } from 'typeorm';

import { List, ListMediaItem, ListStatus } from 'src/entities';
import { CsvParserService } from 'src/modules/csv-parser/csv-parser.service';
import { FileService } from 'src/modules/file/file.service';
import { ListMediaItemService } from 'src/modules/list-media-item/list-media-item.service';
import { TranslationService } from 'src/modules/translation/translation.service';

import { ListService } from './list.service';
import {
  LIST_PROCESSING_JOB,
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
});

const mockListMediaItemsRepository = () => ({
  delete: jest.fn(),
});

const mockFileService = () => ({
  findOne: jest.fn(),
  delete: jest.fn(),
  download: jest.fn(),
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
    fileId: 'file-uuid',
    status: ListStatus.COMPLETED,
    totalItems: 10,
    errorMessage: null,
    createdAt: new Date(),
    ...overrides,
  }) as List;

const makeFile = (overrides = {}) => ({
  id: 'file-uuid',
  userId: 'user-uuid',
  ...overrides,
});

const makeUser = (overrides = {}) => ({
  id: 'user-uuid',
  language: 'en-US',
  ...overrides,
});

describe('ListService', () => {
  let service: ListService;
  let listRepository: ReturnType<typeof mockListRepository>;
  let listMediaItemsRepository: ReturnType<typeof mockListMediaItemsRepository>;
  let fileService: ReturnType<typeof mockFileService>;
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
        { provide: FileService, useFactory: mockFileService },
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
    fileService = module.get(FileService);
    csvParserService = module.get(CsvParserService);
    listMediaItemService = module.get(ListMediaItemService);
    listProcessingQueue = module.get(getQueueToken(LIST_PROCESSING_QUEUE));
  });

  afterEach(() => jest.clearAllMocks());

  describe('create', () => {
    it('should throw ForbiddenException if file not found', async () => {
      fileService.findOne.mockResolvedValue(null as never);

      await expect(
        service.create(
          { name: 'List', fileId: 'file-uuid' },
          makeUser() as never,
        ),
      ).rejects.toThrow(ForbiddenException);

      expect(listRepository.create).not.toHaveBeenCalled();
    });

    it('should throw ForbiddenException if file belongs to another user', async () => {
      fileService.findOne.mockResolvedValue(
        makeFile({ userId: 'other-user' }) as never,
      );

      await expect(
        service.create(
          { name: 'List', fileId: 'file-uuid' },
          makeUser() as never,
        ),
      ).rejects.toThrow(ForbiddenException);
    });

    it('should create list, enqueue processing job and return list', async () => {
      const list = makeList({ status: ListStatus.PROCESSING });
      fileService.findOne.mockResolvedValue(makeFile() as never);
      listRepository.create.mockReturnValue(list);
      listRepository.save.mockResolvedValue(list);

      const result = await service.create(
        { name: 'List', fileId: 'file-uuid' },
        makeUser() as never,
      );

      expect(listRepository.create).toHaveBeenCalledWith({
        name: 'List',
        fileId: 'file-uuid',
        userId: 'user-uuid',
      });
      expect(listProcessingQueue.add).toHaveBeenCalledWith(
        LIST_PROCESSING_JOB,
        { listId: list.id },
        { jobId: list.id },
      );
      expect(fileService.download).not.toHaveBeenCalled();
      expect(result).toBe(list);
    });
  });

  describe('onApplicationBootstrap', () => {
    it('should enqueue lists left in processing state', async () => {
      listRepository.find.mockResolvedValue([
        { id: 'list-1' },
        { id: 'list-2' },
      ] as never);

      await service.onApplicationBootstrap();

      expect(listRepository.find).toHaveBeenCalledWith({
        select: ['id'],
        where: { status: ListStatus.PROCESSING },
      });
      expect(listProcessingQueue.add).toHaveBeenCalledTimes(2);
      expect(listProcessingQueue.add).toHaveBeenCalledWith(
        LIST_PROCESSING_JOB,
        { listId: 'list-2' },
        { jobId: 'list-2' },
      );
    });

    it('should not enqueue anything when no list is processing', async () => {
      listRepository.find.mockResolvedValue([]);

      await service.onApplicationBootstrap();

      expect(listProcessingQueue.add).not.toHaveBeenCalled();
    });
  });

  describe('processList', () => {
    it('should reset list items, save totalItems without episodes and add each non-episode row', async () => {
      const list = makeList({ status: ListStatus.PROCESSING });
      const rows = [
        { Const: 'tt1', Title: 'Title 1', 'Title Type': 'Movie' },
        { Const: 'tt2', Title: 'Title 2', 'Title Type': 'tvEpisode' },
        { Const: 'tt3', Title: 'Title 3', 'Title Type': 'TV Series' },
      ];
      listRepository.findOne.mockResolvedValue(list);
      fileService.download.mockResolvedValue('csv content');
      csvParserService.parseAndValidate.mockResolvedValue(rows as never);

      await service.processList(list.id);

      expect(listMediaItemsRepository.delete).toHaveBeenCalledWith({
        listId: list.id,
      });
      expect(fileService.download).toHaveBeenCalledWith(list.fileId);
      expect(csvParserService.parseAndValidate).toHaveBeenCalledWith(
        'csv content',
        expect.any(Function),
      );
      expect(listRepository.update).toHaveBeenCalledWith(list.id, {
        totalItems: 2,
      });
      expect(listMediaItemService.add).toHaveBeenCalledTimes(2);
      expect(listMediaItemService.add).toHaveBeenCalledWith(
        list.id,
        rows[0],
        0,
      );
      expect(listMediaItemService.add).toHaveBeenCalledWith(
        list.id,
        rows[2],
        1,
      );
    });

    it('should set list status to COMPLETED via update after processing', async () => {
      const list = makeList({ status: ListStatus.PROCESSING });
      listRepository.findOne.mockResolvedValue(list);
      fileService.download.mockResolvedValue('csv content');
      csvParserService.parseAndValidate.mockResolvedValue([]);

      await service.processList(list.id);

      expect(listRepository.update).toHaveBeenLastCalledWith(list.id, {
        status: ListStatus.COMPLETED,
      });
      expect(listRepository.save).not.toHaveBeenCalled();
    });

    it('should skip processing when list no longer exists', async () => {
      listRepository.findOne.mockResolvedValue(null);

      await service.processList('deleted-list');

      expect(fileService.download).not.toHaveBeenCalled();
      expect(listRepository.update).not.toHaveBeenCalled();
    });

    it.each([
      ['CSV is invalid', () => new BadRequestException('Validation failed')],
      ['file is not found', () => new NotFoundException('File not found')],
    ])('should throw UnrecoverableError when %s', async (_label, makeError) => {
      listRepository.findOne.mockResolvedValue(makeList());
      fileService.download.mockResolvedValue('csv content');
      csvParserService.parseAndValidate.mockRejectedValue(makeError());

      await expect(service.processList('list-uuid')).rejects.toThrow(
        UnrecoverableError,
      );
    });

    it('should rethrow transient errors for retry', async () => {
      const error = new Error('GCS unavailable');
      listRepository.findOne.mockResolvedValue(makeList());
      fileService.download.mockRejectedValue(error);

      await expect(service.processList('list-uuid')).rejects.toBe(error);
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
        relations: ['file'],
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
    it('should delete file and remove list', async () => {
      const list = makeList();
      listRepository.findOne.mockResolvedValue(list);
      fileService.delete.mockResolvedValue(undefined);
      listRepository.delete.mockResolvedValue(list);

      await service.delete('list-uuid', 'user-uuid');

      expect(fileService.delete).toHaveBeenCalledWith(list.fileId);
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
        fileId: `file-${startId + i}`,
        status: ListStatus.FAILED,
      }));

    it('should page through failed lists by id cursor', async () => {
      const batch1 = makeFailedLists(20);
      const batch2 = makeFailedLists(15, 21);

      listRepository.find
        .mockResolvedValueOnce(batch1 as never)
        .mockResolvedValueOnce(batch2 as never);
      fileService.delete.mockResolvedValue(undefined);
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
      expect(fileService.delete).toHaveBeenCalledTimes(35);
      expect(listRepository.delete).toHaveBeenCalledTimes(35);
    });

    it('should do nothing if there are no failed lists', async () => {
      listRepository.find.mockResolvedValueOnce([]);

      await service.deleteFailedLists();

      expect(listRepository.find).toHaveBeenCalledTimes(1);
      expect(fileService.delete).not.toHaveBeenCalled();
    });

    it('should continue processing remaining lists if some deletions fail', async () => {
      listRepository.find.mockResolvedValueOnce(makeFailedLists(5) as never);
      fileService.delete.mockImplementation((fileId: string) =>
        fileId === 'file-2'
          ? Promise.reject(new Error('fail'))
          : Promise.resolve(undefined),
      );
      listRepository.delete.mockResolvedValue({} as never);

      await service.deleteFailedLists();

      expect(fileService.delete).toHaveBeenCalledTimes(5);
      expect(listRepository.delete).toHaveBeenCalledTimes(4);
    });
  });
});
