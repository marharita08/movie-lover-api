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
import {
  List,
  ListMediaItem,
  ListStatus,
  MediaPerson,
  MediaType,
} from 'src/entities';
import { CsvParserService } from 'src/modules/csv-parser/csv-parser.service';
import { FileService } from 'src/modules/file/file.service';
import { ListMediaItemService } from 'src/modules/list-media-item/list-media-item.service';
import { TranslationService } from 'src/modules/translation/translation.service';
import { forEachBatch, getErrorMessage } from 'src/utils';

import { UserDto } from '../user/dto';

import {
  CreateListDto,
  GetListsQueryDto,
  GetMediaItemsQueryDto,
  GetPersonStatsQuery,
  GetRatingStatsQueryDto,
  IMDBRow,
} from './dto';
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
    @InjectRepository(MediaPerson)
    private mediaPersonsRepository: Repository<MediaPerson>,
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

  async getGenreAnalytics(listId: string, userId: string) {
    const list = await this.findOne(listId, userId);
    this.checkListStatus(list);

    const result: { genre: string; count: string }[] =
      await this.listMediaItemsRepository
        .createQueryBuilder('lmi')
        .innerJoin('lmi.mediaItem', 'media')
        .select('unnest(media.genres)', 'genre')
        .addSelect('COUNT(*)', 'count')
        .where('lmi.listId = :listId', { listId })
        .groupBy('genre')
        .orderBy('count', 'DESC')
        .getRawMany();

    const genreStats = result.reduce(
      (acc, { genre, count }) => {
        acc[genre] = parseInt(count);
        return acc;
      },
      {} as Record<string, number>,
    );

    return genreStats;
  }

  async getPersonsAnalytics(
    listId: string,
    userId: string,
    query: GetPersonStatsQuery,
  ) {
    const list = await this.findOne(listId, userId);
    this.checkListStatus(list);

    const { role, search, page = 1, limit = 10 } = query;

    let baseQueryBuilder = this.mediaPersonsRepository
      .createQueryBuilder('mp')
      .innerJoin('mp.person', 'person')
      .innerJoin('mp.mediaItem', 'media')
      .innerJoin('media.listMediaItems', 'lmi')
      .where('lmi.listId = :listId', { listId })
      .andWhere('mp.role = :role', { role });

    if (search) {
      const personIdsSubQuery = this.mediaPersonsRepository
        .createQueryBuilder('mp_search')
        .innerJoin('mp_search.person', 'person_search')
        .innerJoin('mp_search.mediaItem', 'media_search')
        .innerJoin('media_search.listMediaItems', 'lmi_search')
        .select('DISTINCT person_search.id')
        .where('lmi_search.listId = :listId')
        .andWhere('mp_search.role = :role')
        .andWhere(
          '(LOWER(person_search.name) LIKE LOWER(:search) OR LOWER(media_search.title) LIKE LOWER(:search))',
        );

      baseQueryBuilder = baseQueryBuilder
        .andWhere(`person.id IN (${personIdsSubQuery.getQuery()})`)
        .setParameter('search', `%${search}%`);
    }

    const subQuery = baseQueryBuilder
      .select('person.tmdbId', 'id')
      .addSelect('person.name', 'name')
      .addSelect('person.profilePath', 'profilePath')
      .addSelect('COUNT(DISTINCT media.id)', 'itemCount')
      .addSelect('ARRAY_AGG(DISTINCT media.title)', 'titles')
      .groupBy('person.tmdbId')
      .addGroupBy('person.name')
      .addGroupBy('person.profilePath');

    const result: {
      id: string;
      name: string;
      profilePath: string;
      itemCount: string;
      titles: string[];
      totalCount: string;
    }[] = await this.mediaPersonsRepository.manager
      .createQueryBuilder()
      .select('sub.*')
      .addSelect('COUNT(*) OVER()', 'totalCount')
      .from(`(${subQuery.getQuery()})`, 'sub')
      .setParameters(subQuery.getParameters())
      .orderBy('sub."itemCount"', 'DESC')
      .addOrderBy('sub.name', 'ASC')
      .limit(limit)
      .offset((page - 1) * limit)
      .getRawMany();

    const total = result.length > 0 ? parseInt(result[0].totalCount) : 0;

    return {
      results: result.map((row) => ({
        id: row.id,
        name: row.name,
        profilePath: row.profilePath,
        itemCount: parseInt(row.itemCount),
        titles: Array.isArray(row.titles) ? row.titles.join(', ') : row.titles,
      })),
      totalPages: Math.ceil(total / limit),
      page,
      totalResults: total,
    };
  }

  async getMediaItems(
    id: string,
    userId: string,
    query: GetMediaItemsQueryDto,
  ) {
    const list = await this.findOne(id, userId);
    this.checkListStatus(list);

    const { page = 1, limit = 10, search } = query;

    let subQuery = this.listMediaItemsRepository
      .createQueryBuilder('lmi')
      .innerJoin('lmi.mediaItem', 'media')
      .select('media.tmdbId', 'id')
      .addSelect('media.title', 'title')
      .addSelect('media.posterPath', 'posterPath')
      .addSelect('media.type', 'type')
      .addSelect('media.imdbId', 'imdbId')
      .addSelect('lmi.position', 'position')
      .where('lmi.listId = :listId', { listId: id });

    if (search) {
      subQuery = subQuery.andWhere('LOWER(media.title) LIKE LOWER(:search)', {
        search: `%${search}%`,
      });
    }

    const result: {
      id: number;
      title: string;
      posterPath: string;
      type: MediaType;
      imdbId: string;
      position: number;
      totalCount: string;
    }[] = await this.listMediaItemsRepository.manager
      .createQueryBuilder()
      .select('sub.*')
      .addSelect('COUNT(*) OVER()', 'totalCount')
      .from(`(${subQuery.getQuery()})`, 'sub')
      .setParameters(subQuery.getParameters())
      .orderBy('sub.position', 'DESC')
      .limit(limit)
      .offset((page - 1) * limit)
      .getRawMany();

    const total = result.length > 0 ? parseInt(result[0].totalCount) : 0;

    return {
      results: result.map((row) => ({
        id: row.id,
        title: row.title,
        posterPath: row.posterPath,
        type: row.type,
        imdbId: row.imdbId,
      })),
      totalPages: Math.ceil(total / limit),
      page,
      totalResults: total,
    };
  }

  async getMediaTypeStats(listId: string, userId: string) {
    const list = await this.findOne(listId, userId);
    this.checkListStatus(list);

    const result: {
      type: MediaType;
      count: string;
    }[] = await this.listMediaItemsRepository
      .createQueryBuilder('lmi')
      .innerJoin('lmi.mediaItem', 'media')
      .select('media.type', 'type')
      .addSelect('COUNT(*)', 'count')
      .where('lmi.listId = :listId', { listId })
      .groupBy('media.type')
      .getRawMany();

    const mediaTypeStats = result.reduce(
      (acc, { type, count }) => {
        acc[type] = parseInt(count);
        return acc;
      },
      {} as Record<MediaType, number>,
    );

    return mediaTypeStats;
  }

  async getRatingStats(
    listId: string,
    userId: string,
    query: GetRatingStatsQueryDto,
  ) {
    const list = await this.findOne(listId, userId);
    this.checkListStatus(list);

    const qb = this.listMediaItemsRepository
      .createQueryBuilder('lmi')
      .innerJoin('lmi.mediaItem', 'media')
      .select('lmi.userRating', 'rating')
      .addSelect('COUNT(*)', 'count')
      .where('lmi.listId = :listId', { listId })
      .andWhere('lmi.userRating IS NOT NULL')
      .groupBy('rating')
      .orderBy('count', 'DESC');

    if (query.genre) {
      qb.andWhere(':genre = ANY(media.genres)', { genre: query.genre });
    }

    if (query.year) {
      qb.andWhere('media.year = :year', { year: query.year });
    }

    if (query.type) {
      qb.andWhere('media.type = :type', { type: query.type });
    }

    const result: { rating: string; count: string }[] = await qb.getRawMany();
    const ratingStats = Array.from({ length: 10 }, (_, i) => i + 1).reduce(
      (acc, rating) => {
        const found = result.find((r) => Number(r.rating) === rating);
        acc[rating] = found ? parseInt(found.count) : 0;
        return acc;
      },
      {} as Record<number, number>,
    );

    return ratingStats;
  }

  async getGenres(listId: string, userId: string) {
    const list = await this.findOne(listId, userId);
    this.checkListStatus(list);

    const result: { genre: string }[] = await this.listMediaItemsRepository
      .createQueryBuilder('lmi')
      .innerJoin('lmi.mediaItem', 'media')
      .select('DISTINCT unnest(media.genres)', 'genre')
      .where('lmi.listId = :listId', { listId })
      .orderBy('genre', 'ASC')
      .getRawMany();

    const genres = result.map((row) => row.genre);

    return genres;
  }

  async getYears(listId: string, userId: string) {
    const list = await this.findOne(listId, userId);
    this.checkListStatus(list);

    const result: { year: number }[] = await this.listMediaItemsRepository
      .createQueryBuilder('lmi')
      .innerJoin('lmi.mediaItem', 'media')
      .select('DISTINCT media.year', 'year')
      .where('lmi.listId = :listId', { listId })
      .andWhere('media.year IS NOT NULL')
      .orderBy('year', 'ASC')
      .getRawMany();

    const years = result.map((row) => row.year);

    return years;
  }

  async getYearsAnalytics(listId: string, userId: string) {
    const list = await this.findOne(listId, userId);
    this.checkListStatus(list);

    const result: { year: string; count: string }[] =
      await this.listMediaItemsRepository
        .createQueryBuilder('lmi')
        .innerJoin('lmi.mediaItem', 'media')
        .select('media.year', 'year')
        .addSelect('COUNT(*)', 'count')
        .where('lmi.listId = :listId', { listId })
        .groupBy('year')
        .orderBy('count', 'DESC')
        .getRawMany();

    const yearStats = result.reduce(
      (acc, { year, count }) => {
        acc[year] = parseInt(count);
        return acc;
      },
      {} as Record<string, number>,
    );

    return yearStats;
  }

  async getAmountStats(listId: string, userId: string) {
    const list = await this.findOne(listId, userId);
    this.checkListStatus(list);

    const total = await this.listMediaItemsRepository
      .createQueryBuilder('lmi')
      .innerJoin('lmi.mediaItem', 'media')
      .where('lmi.listId = :listId', { listId })
      .getCount();

    const totalMoviesRuntime = await this.listMediaItemsRepository
      .createQueryBuilder('lmi')
      .innerJoin('lmi.mediaItem', 'media')
      .select('SUM(media.runtime)', 'totalRuntime')
      .where('lmi.listId = :listId', { listId })
      .andWhere('media.type = :type', { type: MediaType.MOVIE })
      .getRawOne();

    const totalTVShowsRuntime = await this.listMediaItemsRepository
      .createQueryBuilder('lmi')
      .innerJoin('lmi.mediaItem', 'media')
      .select('SUM(media.runtime * media.numberOfEpisodes)', 'totalRuntime')
      .where('lmi.listId = :listId', { listId })
      .andWhere('media.type = :type', { type: MediaType.TV })
      .getRawOne();

    return {
      total,
      totalMoviesRuntime: totalMoviesRuntime.totalRuntime,
      totalTVShowsRuntime: totalTVShowsRuntime.totalRuntime,
      totalRuntime:
        Number(totalMoviesRuntime.totalRuntime) +
        Number(totalTVShowsRuntime.totalRuntime),
    };
  }

  async getUpcomingTVShows(
    listId: string,
    userId: string,
    query: GetMediaItemsQueryDto,
  ) {
    const list = await this.findOne(listId, userId);
    this.checkListStatus(list);

    const { page = 1, limit = 10 } = query;

    const qb = this.listMediaItemsRepository
      .createQueryBuilder('lmi')
      .innerJoin('lmi.mediaItem', 'media')
      .select('media.tmdbId', 'id')
      .addSelect('media.title', 'title')
      .addSelect('media.posterPath', 'posterPath')
      .where('lmi.listId = :listId', { listId })
      .andWhere('media.type = :type', { type: MediaType.TV })
      .andWhere('media.nextEpisodeAirDate IS NOT NULL')
      .orderBy('media.nextEpisodeAirDate', 'ASC')
      .offset((page - 1) * limit)
      .limit(limit);

    const items = await qb.getRawMany();

    const countQb = this.listMediaItemsRepository
      .createQueryBuilder('lmi')
      .innerJoin('lmi.mediaItem', 'media')
      .where('lmi.listId = :listId', { listId })
      .andWhere('media.type = :type', { type: MediaType.TV })
      .andWhere('media.nextEpisodeAirDate IS NOT NULL');

    const total = await countQb.getCount();

    return {
      results: items,
      totalPages: Math.ceil(total / limit),
      page,
      totalResults: total,
    };
  }

  async getCountryAnalytics(listId: string, userId: string) {
    const list = await this.findOne(listId, userId);
    this.checkListStatus(list);

    const result: { country: string; count: string }[] =
      await this.listMediaItemsRepository
        .createQueryBuilder('lmi')
        .innerJoin('lmi.mediaItem', 'media')
        .select('unnest(media.countries)', 'country')
        .addSelect('COUNT(*)', 'count')
        .where('lmi.listId = :listId', { listId })
        .groupBy('country')
        .orderBy('count', 'DESC')
        .getRawMany();

    const countryStats = result.reduce(
      (acc, { country, count }) => {
        acc[country] = parseInt(count);
        return acc;
      },
      {} as Record<string, number>,
    );

    return countryStats;
  }

  async getCompanyAnalytics(listId: string, userId: string) {
    const list = await this.findOne(listId, userId);
    this.checkListStatus(list);

    const result: { company: string; count: string }[] =
      await this.listMediaItemsRepository
        .createQueryBuilder('lmi')
        .innerJoin('lmi.mediaItem', 'media')
        .select('unnest(media.companies)', 'company')
        .addSelect('COUNT(*)', 'count')
        .where('lmi.listId = :listId', { listId })
        .groupBy('company')
        .orderBy('count', 'DESC')
        .limit(40)
        .getRawMany();

    const companyStats = result.reduce(
      (acc, { company, count }) => {
        acc[company] = parseInt(count);
        return acc;
      },
      {} as Record<string, number>,
    );

    return companyStats;
  }

  private checkListStatus(list: List) {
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
