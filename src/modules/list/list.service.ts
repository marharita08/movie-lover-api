import { InjectQueue } from '@nestjs/bullmq';
import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  OnApplicationBootstrap,
} from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { Queue } from 'bullmq';
import { ILike, In, MoreThan, Not, Repository } from 'typeorm';

import { TranslationKeys } from 'src/const/translations/keys';
import { List, ListMediaItem, ListStatus } from 'src/entities';
import { CsvParserService } from 'src/modules/csv-parser/csv-parser.service';
import { ListMediaItemService } from 'src/modules/list-media-item/list-media-item.service';
import { TranslationService } from 'src/modules/translation/translation.service';
import { TraceCalls } from 'src/tracing/trace-calls.decorator';
import { forEachBatch } from 'src/utils';

import {
  TASTE_PROFILE_DEBOUNCE_MS,
  TASTE_PROFILE_JOB,
  TASTE_PROFILE_QUEUE,
  TasteProfileJobData,
  toTasteProfileDeduplicationId,
} from '../profile/const/taste-profile-queue';
import { UserDto } from '../user/dto';

import {
  CreateListDto,
  GetListsQueryDto,
  IMDBRow,
  ListSummary,
  UpdateListDto,
} from './dto';
import {
  LIST_PROCESSING_JOB,
  LIST_PROCESSING_JOB_LOST_ERROR,
  LIST_PROCESSING_QUEUE,
  ListProcessingJobData,
} from './const/list-processing-queue';

@Injectable()
@TraceCalls()
export class ListService implements OnApplicationBootstrap {
  private readonly logger = new Logger(ListService.name);

  constructor(
    @InjectQueue(LIST_PROCESSING_QUEUE)
    private readonly listProcessingQueue: Queue<ListProcessingJobData>,
    @InjectQueue(TASTE_PROFILE_QUEUE)
    private readonly tasteProfileQueue: Queue<TasteProfileJobData>,
    @InjectRepository(List)
    private readonly listRepository: Repository<List>,
    @InjectRepository(ListMediaItem)
    private listMediaItemsRepository: Repository<ListMediaItem>,
    private readonly csvParserService: CsvParserService,
    private readonly listMediaItemService: ListMediaItemService,
    private readonly i18n: TranslationService,
  ) {}

  async onApplicationBootstrap() {
    const processingLists = await this.listRepository.find({
      select: ['id'],
      where: { status: ListStatus.PROCESSING },
    });

    if (processingLists.length === 0) {
      return;
    }

    const listIdsWithoutJob = (
      await Promise.all(
        processingLists.map(async (list) =>
          (await this.listProcessingQueue.getJob(list.id)) ? null : list.id,
        ),
      )
    ).filter((listId) => listId !== null);

    if (listIdsWithoutJob.length === 0) {
      return;
    }

    this.logger.warn(
      `Marking ${listIdsWithoutJob.length} processing lists without a queued job as failed`,
    );

    await Promise.all(
      listIdsWithoutJob.map((listId) =>
        this.markProcessingFailed(listId, LIST_PROCESSING_JOB_LOST_ERROR),
      ),
    );
  }

  @Cron(CronExpression.EVERY_DAY_AT_4AM)
  async deleteFailedLists() {
    this.logger.log('Deleting failed lists');

    const totalProcessed = await forEachBatch(
      (lastId, take) =>
        this.listRepository.find({
          where: {
            status: ListStatus.FAILED,
            ...(lastId && { id: MoreThan(lastId) }),
          },
          order: { id: 'ASC' },
          take,
        }),
      async (failedLists) => {
        this.logger.log(`Processing batch: ${failedLists.length} failed lists`);

        await Promise.all(
          failedLists.map(async (list) => {
            try {
              await this.listRepository.delete(list.id);

              this.logger.log(`Deleted list ${list.name} (ID: ${list.id})`);
            } catch (error) {
              this.logger.error(
                `Error deleting list ${list.id} (${list.name}):`,
                error,
              );
            }
          }),
        );
      },
    );

    this.logger.log(`Completed deleting ${totalProcessed} failed lists`);
  }

  async create(
    dto: CreateListDto,
    file: Express.Multer.File,
    user: UserDto,
  ): Promise<List> {
    const mediaRows = await this.parseMediaRows(file);

    const list = this.listRepository.create({
      name: dto.name,
      userId: user.id,
      totalItems: mediaRows.length,
    });

    const savedList = await this.listRepository.save(list);
    await this.enqueueProcessing(savedList.id, mediaRows);

    return savedList;
  }

  async findAll(
    query: GetListsQueryDto,
    userId: string,
  ): Promise<{
    results: List[];
    totalPages: number;
    page: number;
    totalResults: number;
  }> {
    const { name, status, page = 1, limit = 10 } = query;

    const where: any = { userId };
    if (name) {
      where.name = ILike(`%${name}%`);
    }
    if (status) {
      where.status = status;
    }

    const [data, total] = await this.listRepository.findAndCount({
      where,
      skip: (page - 1) * limit,
      take: limit,
      order: { createdAt: 'DESC' },
    });

    return {
      results: data,
      totalPages: Math.ceil(total / limit),
      page,
      totalResults: total,
    };
  }

  async findCompletedListSummaries(userId: string): Promise<ListSummary[]> {
    return this.listRepository.find({
      select: ['name', 'totalItems'],
      where: { userId, status: ListStatus.COMPLETED },
      order: { createdAt: 'DESC' },
    });
  }

  async findOne(id: string, userId: string): Promise<List> {
    const list = await this.listRepository.findOne({
      where: { id, userId },
    });

    if (!list) {
      throw new NotFoundException(
        this.i18n.t(TranslationKeys.ERROR_LIST_NOT_FOUND, { args: { id } }),
      );
    }

    return list;
  }

  /** Renames the list and/or queues syncing its items with the rows of `file`. */
  async update(
    id: string,
    dto: UpdateListDto,
    file: Express.Multer.File | undefined,
    userId: string,
  ): Promise<List> {
    if (dto.name === undefined && !file) {
      throw new BadRequestException(
        this.i18n.t(TranslationKeys.ERROR_LIST_UPDATE_EMPTY),
      );
    }

    const list = await this.findOne(id, userId);

    if (file) {
      await this.startSync(list, file, dto.name);
    } else {
      await this.listRepository.update(id, { name: dto.name });

      if (list.status === ListStatus.COMPLETED) {
        await this.scheduleTasteProfileUpdate(userId);
      }
    }

    return this.findOne(id, userId);
  }

  async delete(id: string, userId: string): Promise<void> {
    const list = await this.findOne(id, userId);
    await this.listRepository.delete(list.id);

    if (list.status === ListStatus.COMPLETED) {
      await this.scheduleTasteProfileUpdate(userId);
    }
  }

  /** Makes the list items match the rows: adds, updates and removes titles, keeping the row order. */
  async processList(listId: string, mediaRows: IMDBRow[]): Promise<void> {
    const list = await this.listRepository.findOne({ where: { id: listId } });

    if (!list) {
      this.logger.warn(`List ${listId} no longer exists, skipping processing`);
      return;
    }

    const existingItems = await this.listMediaItemsRepository.find({
      select: {
        id: true,
        mediaItem: { id: true, imdbId: true },
      },
      where: { listId },
      relations: { mediaItem: true },
    });
    const existingIds = new Map(
      existingItems.map((item) => [item.mediaItem.imdbId, item.id]),
    );

    const BATCH_SIZE = 10;
    for (let i = 0; i < mediaRows.length; i += BATCH_SIZE) {
      const batch = mediaRows.slice(i, i + BATCH_SIZE);
      await Promise.all(
        batch.map((row, index) => {
          const existingId = existingIds.get(row.Const);

          return existingId
            ? this.listMediaItemService.update(existingId, row, i + index)
            : this.listMediaItemService.add(listId, row, i + index);
        }),
      );

      this.logger.log(
        `Processed ${Math.min(i + BATCH_SIZE, mediaRows.length)}/${mediaRows.length} items`,
      );
    }

    const fileIds = new Set(mediaRows.map((row) => row.Const));
    const removedItemIds = existingItems
      .filter((item) => !fileIds.has(item.mediaItem.imdbId))
      .map((item) => item.id);

    if (removedItemIds.length > 0) {
      await this.listMediaItemsRepository.delete({ id: In(removedItemIds) });
    }

    await this.listRepository.update(listId, {
      status: ListStatus.COMPLETED,
      totalItems: await this.listMediaItemsRepository.countBy({ listId }),
    });

    this.logger.log(`List ${listId} processing completed`);

    await this.scheduleTasteProfileUpdate(list.userId);
  }

  /** Stores the error and marks the list as failed, or as completed when it already has items. */
  async markProcessingFailed(listId: string, errorMessage: string) {
    this.logger.error(`List ${listId} processing failed: ${errorMessage}`);

    const itemCount = await this.listMediaItemsRepository.countBy({ listId });

    if (itemCount === 0) {
      await this.listRepository.update(listId, {
        status: ListStatus.FAILED,
        errorMessage,
      });
      return;
    }

    await this.listRepository.update(listId, {
      status: ListStatus.COMPLETED,
      totalItems: itemCount,
      errorMessage,
    });

    const list = await this.listRepository.findOne({ where: { id: listId } });

    if (list) {
      await this.scheduleTasteProfileUpdate(list.userId);
    }
  }

  /** Parses the file into rows without episodes, rejecting a file that has no other titles. */
  private async parseMediaRows(file: Express.Multer.File): Promise<IMDBRow[]> {
    const rows = await this.csvParserService.parseAndValidate(
      file.buffer.toString('utf-8'),
      IMDBRow,
    );

    const mediaRows = rows.filter(
      (row) => !row['Title Type']?.includes('Episode'),
    );

    if (mediaRows.length === 0) {
      throw new BadRequestException(
        this.i18n.t(TranslationKeys.ERROR_LIST_FILE_NO_TITLES),
      );
    }

    return mediaRows;
  }

  /** Switches the list to processing and queues the file rows, restoring the list if queueing fails. */
  private async startSync(
    list: List,
    file: Express.Multer.File,
    name: string = list.name,
  ): Promise<void> {
    const mediaRows = await this.parseMediaRows(file);

    const { affected } = await this.listRepository.update(
      { id: list.id, status: Not(ListStatus.PROCESSING) },
      { name, status: ListStatus.PROCESSING, errorMessage: null },
    );

    if (!affected) {
      throw new BadRequestException(
        this.i18n.t(TranslationKeys.ERROR_LIST_STILL_PROCESSING),
      );
    }

    try {
      await this.enqueueProcessing(list.id, mediaRows);
    } catch (error) {
      await this.listRepository.update(list.id, {
        name: list.name,
        status: list.status,
        errorMessage: list.errorMessage,
      });
      throw error;
    }
  }

  private async enqueueProcessing(
    listId: string,
    rows: IMDBRow[],
  ): Promise<void> {
    await this.listProcessingQueue.add(
      LIST_PROCESSING_JOB,
      { listId, rows },
      { jobId: listId },
    );
  }

  /** Queues a taste profile regeneration that is postponed while further list changes keep arriving. */
  private async scheduleTasteProfileUpdate(userId: string): Promise<void> {
    try {
      await this.tasteProfileQueue.add(
        TASTE_PROFILE_JOB,
        { userId },
        {
          delay: TASTE_PROFILE_DEBOUNCE_MS,
          deduplication: {
            id: toTasteProfileDeduplicationId(userId),
            ttl: TASTE_PROFILE_DEBOUNCE_MS,
            extend: true,
            replace: true,
          },
        },
      );
    } catch (error) {
      this.logger.error(
        `Failed to queue taste profile update for ${userId}`,
        error,
      );
    }
  }

  checkListStatus(list: List) {
    if (list.status !== ListStatus.COMPLETED) {
      if (list.status === ListStatus.PROCESSING) {
        throw new BadRequestException(
          this.i18n.t(TranslationKeys.ERROR_LIST_STILL_PROCESSING),
        );
      }

      throw new BadRequestException(
        this.i18n.t(TranslationKeys.ERROR_LIST_PROCESSING_FAILED, {
          args: { error: list.errorMessage || 'Unknown error.' },
        }),
      );
    }
  }
}
