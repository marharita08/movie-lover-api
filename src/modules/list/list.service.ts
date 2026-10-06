import { InjectQueue } from '@nestjs/bullmq';
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  OnApplicationBootstrap,
} from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { Queue, UnrecoverableError } from 'bullmq';
import { ILike, MoreThan, Repository } from 'typeorm';

import { TranslationKeys } from 'src/const/translations/keys';
import { List, ListMediaItem, ListStatus } from 'src/entities';
import { CsvParserService } from 'src/modules/csv-parser/csv-parser.service';
import { FileService } from 'src/modules/file/file.service';
import { ListMediaItemService } from 'src/modules/list-media-item/list-media-item.service';
import { TranslationService } from 'src/modules/translation/translation.service';
import { forEachBatch, getErrorMessage } from 'src/utils';

import { UserDto } from '../user/dto';

import { CreateListDto, GetListsQueryDto, IMDBRow } from './dto';
import {
  LIST_PROCESSING_JOB,
  LIST_PROCESSING_QUEUE,
  ListProcessingJobData,
} from './const/list-processing-queue';

@Injectable()
export class ListService implements OnApplicationBootstrap {
  private readonly logger = new Logger(ListService.name);

  constructor(
    @InjectQueue(LIST_PROCESSING_QUEUE)
    private readonly listProcessingQueue: Queue<ListProcessingJobData>,
    @InjectRepository(List)
    private readonly listRepository: Repository<List>,
    @InjectRepository(ListMediaItem)
    private listMediaItemsRepository: Repository<ListMediaItem>,
    private readonly fileService: FileService,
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

    this.logger.log(
      `Re-enqueueing ${processingLists.length} lists left in processing state`,
    );

    await Promise.all(
      processingLists.map((list) => this.enqueueProcessing(list.id)),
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
              await this.fileService.delete(list.fileId);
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

  async create(dto: CreateListDto, user: UserDto) {
    const file = await this.fileService.findOne(dto.fileId);

    if (!file || file.userId !== user.id) {
      throw new ForbiddenException(
        this.i18n.t(TranslationKeys.ERROR_FILE_NOT_FOUND_OR_ACCESS_DENIED),
      );
    }

    const list = this.listRepository.create({
      name: dto.name,
      fileId: dto.fileId,
      userId: user.id,
    });

    const savedList = await this.listRepository.save(list);
    await this.enqueueProcessing(savedList.id);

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
      relations: ['file'],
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

  async delete(id: string, userId: string): Promise<void> {
    const list = await this.findOne(id, userId);
    await this.fileService.delete(list.fileId);
    await this.listRepository.delete(list.id);
  }

  async processList(listId: string): Promise<void> {
    const list = await this.listRepository.findOne({ where: { id: listId } });

    if (!list) {
      this.logger.warn(`List ${listId} no longer exists, skipping processing`);
      return;
    }

    await this.listMediaItemsRepository.delete({ listId });

    const rows = await this.loadRows(list);
    const mediaRows = rows.filter(
      (row) => !row['Title Type']?.includes('Episode'),
    );

    await this.listRepository.update(listId, { totalItems: mediaRows.length });

    const BATCH_SIZE = 10;
    for (let i = 0; i < mediaRows.length; i += BATCH_SIZE) {
      const batch = mediaRows.slice(i, i + BATCH_SIZE);
      await Promise.all(
        batch.map((row, index) =>
          this.listMediaItemService.add(listId, row, i + index),
        ),
      );

      this.logger.log(
        `Processed ${Math.min(i + BATCH_SIZE, mediaRows.length)}/${mediaRows.length} items`,
      );
    }

    await this.listRepository.update(listId, {
      status: ListStatus.COMPLETED,
    });

    this.logger.log(`List ${listId} processing completed`);
  }

  async markProcessingFailed(listId: string, errorMessage: string) {
    this.logger.error(`List ${listId} processing failed: ${errorMessage}`);

    await this.listRepository.update(listId, {
      status: ListStatus.FAILED,
      errorMessage,
    });
  }

  private async enqueueProcessing(listId: string): Promise<void> {
    await this.listProcessingQueue.add(
      LIST_PROCESSING_JOB,
      { listId },
      { jobId: listId },
    );
  }

  private async loadRows(list: List): Promise<IMDBRow[]> {
    try {
      const csvContent = await this.fileService.download(list.fileId);
      return await this.csvParserService.parseAndValidate(csvContent, IMDBRow);
    } catch (error) {
      if (
        error instanceof BadRequestException ||
        error instanceof NotFoundException
      ) {
        throw new UnrecoverableError(getErrorMessage(error));
      }

      throw error;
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

  async getListsWithMediaItems(userId: string) {
    return this.listRepository.find({
      where: { userId, status: ListStatus.COMPLETED },
      relations: ['listMediaItems', 'listMediaItems.mediaItem', 'file'],
      order: { createdAt: 'DESC' },
      take: 10,
    });
  }
}
