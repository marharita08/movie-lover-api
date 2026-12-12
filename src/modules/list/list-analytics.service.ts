import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ObjectLiteral, Repository, SelectQueryBuilder } from 'typeorm';

import {
  List,
  ListMediaItem,
  ListStatus,
  MediaItem,
  MediaPerson,
  MediaType,
  Person,
  PersonRole,
} from 'src/entities';
import { TraceCalls } from 'src/tracing/trace-calls.decorator';

import {
  DimensionStat,
  GetMediaItemsQueryDto,
  GetPersonStatsQuery,
  GetRatingStatsQueryDto,
  LibraryScope,
  LibraryStatsDimension,
  ListBreakdown,
  RatedTitle,
  RatedTitlesOrder,
  RatingSummary,
  RatingTrend,
  RatingTrends,
} from './dto';
import { ListService } from './list.service';

const ARRAY_DIMENSION_COLUMNS: Partial<Record<LibraryStatsDimension, string>> =
  {
    [LibraryStatsDimension.GENRE]: 'media.genres',
    [LibraryStatsDimension.COUNTRY]: 'media.countries',
    [LibraryStatsDimension.KEYWORD]: 'media.keywords',
  };

const PERSON_DIMENSION_ROLES: Partial<
  Record<LibraryStatsDimension, PersonRole>
> = {
  [LibraryStatsDimension.DIRECTOR]: PersonRole.DIRECTOR,
  [LibraryStatsDimension.ACTOR]: PersonRole.ACTOR,
};

@Injectable()
@TraceCalls({ skip: ['parseNullableFloat'] })
export class ListAnalyticsService {
  constructor(
    @InjectRepository(List)
    private readonly listRepository: Repository<List>,
    @InjectRepository(ListMediaItem)
    private readonly listMediaItemsRepository: Repository<ListMediaItem>,
    private readonly listService: ListService,
  ) {}

  async getGenreAnalytics(scope: LibraryScope) {
    return this.getCountsRecord(scope, 'unnest(media.genres)');
  }

  async getCountryAnalytics(scope: LibraryScope) {
    return this.getCountsRecord(scope, 'unnest(media.countries)');
  }

  async getCompanyAnalytics(scope: LibraryScope) {
    return this.getCountsRecord(scope, 'unnest(media.companies)', 40);
  }

  async getYearsAnalytics(scope: LibraryScope) {
    return this.getCountsRecord(scope, 'media.year');
  }

  async getMediaTypeStats(scope: LibraryScope) {
    return this.getCountsRecord(scope, 'media.type') as Promise<
      Record<MediaType, number>
    >;
  }

  async getPersonsAnalytics(scope: LibraryScope, query: GetPersonStatsQuery) {
    await this.assertScopeReady(scope);

    const { role, search, page = 1, limit = 10 } = query;

    const qb = this.createPersonsQuery(scope, role)
      .select('person.tmdbId', 'id')
      .addSelect('person.name', 'name')
      .addSelect('person.profilePath', 'profilePath')
      .addSelect('COUNT(*)', 'itemCount')
      .addSelect('ARRAY_AGG(DISTINCT media.title)', 'titles')
      .addSelect('COUNT(*) OVER()', 'totalCount')
      .groupBy('person.id')
      .orderBy('"itemCount"', 'DESC')
      .addOrderBy('person.name', 'ASC')
      .limit(limit)
      .offset((page - 1) * limit);

    if (search) {
      qb.having(
        'BOOL_OR(LOWER(person.name) LIKE LOWER(:search) OR LOWER(media.title) LIKE LOWER(:search))',
        { search: `%${search}%` },
      );
    }

    const result: {
      id: string;
      name: string;
      profilePath: string;
      itemCount: string;
      titles: string[];
      totalCount: string;
    }[] = await qb.getRawMany();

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
    listId: string,
    userId: string,
    query: GetMediaItemsQueryDto,
  ) {
    await this.assertScopeReady({ userId, listId });

    const { page = 1, limit = 10, search } = query;

    const qb = this.listMediaItemsRepository
      .createQueryBuilder('lmi')
      .innerJoin('lmi.mediaItem', 'media')
      .select('media.tmdbId', 'id')
      .addSelect('media.title', 'title')
      .addSelect('media.posterPath', 'posterPath')
      .addSelect('media.type', 'type')
      .addSelect('media.imdbId', 'imdbId')
      .addSelect('COUNT(*) OVER()', 'totalCount')
      .where('lmi.listId = :listId', { listId })
      .orderBy('lmi.position', 'DESC')
      .limit(limit)
      .offset((page - 1) * limit);

    if (search) {
      qb.andWhere('LOWER(media.title) LIKE LOWER(:search)', {
        search: `%${search}%`,
      });
    }

    const result: {
      id: number;
      title: string;
      posterPath: string;
      type: MediaType;
      imdbId: string;
      totalCount: string;
    }[] = await qb.getRawMany();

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

  async getRatingStats(scope: LibraryScope, query: GetRatingStatsQueryDto) {
    await this.assertScopeReady(scope);

    const qb = this.createLibraryQuery(scope)
      .select('li."userRating"', 'rating')
      .addSelect('COUNT(*)', 'count')
      .andWhere('li."userRating" IS NOT NULL')
      .groupBy('li."userRating"');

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

    return Array.from({ length: 10 }, (_, i) => i + 1).reduce(
      (acc, rating) => {
        const found = result.find((r) => Number(r.rating) === rating);
        acc[rating] = found ? parseInt(found.count) : 0;
        return acc;
      },
      {} as Record<number, number>,
    );
  }

  async getGenres(scope: LibraryScope) {
    await this.assertScopeReady(scope);

    const result: { genre: string }[] = await this.createLibraryQuery(scope)
      .select('DISTINCT unnest(media.genres)', 'genre')
      .orderBy('genre', 'ASC')
      .getRawMany();

    return result.map((row) => row.genre);
  }

  async getYears(scope: LibraryScope) {
    await this.assertScopeReady(scope);

    const result: { year: number }[] = await this.createLibraryQuery(scope)
      .select('DISTINCT media.year', 'year')
      .andWhere('media.year IS NOT NULL')
      .orderBy('year', 'ASC')
      .getRawMany();

    return result.map((row) => row.year);
  }

  async getAmountStats(scope: LibraryScope) {
    await this.assertScopeReady(scope);

    const [result]: {
      total: string;
      totalMoviesRuntime: string | null;
      totalTVShowsRuntime: string | null;
    }[] = await this.createLibraryQuery(scope)
      .select('COUNT(*)', 'total')
      .addSelect(
        'SUM(media.runtime) FILTER (WHERE media.type = :movieType)',
        'totalMoviesRuntime',
      )
      .addSelect(
        'SUM(media.runtime * media.numberOfEpisodes) FILTER (WHERE media.type = :tvType)',
        'totalTVShowsRuntime',
      )
      .setParameters({ movieType: MediaType.MOVIE, tvType: MediaType.TV })
      .getRawMany();

    return {
      total: parseInt(result.total),
      totalMoviesRuntime: result.totalMoviesRuntime,
      totalTVShowsRuntime: result.totalTVShowsRuntime,
      totalRuntime:
        Number(result.totalMoviesRuntime) + Number(result.totalTVShowsRuntime),
    };
  }

  async getUpcomingTVShows(scope: LibraryScope, query: GetMediaItemsQueryDto) {
    await this.assertScopeReady(scope);

    const { page = 1, limit = 10 } = query;

    const result: {
      id: number;
      title: string;
      posterPath: string;
      totalCount: string;
    }[] = await this.createLibraryQuery(scope)
      .select('media.tmdbId', 'id')
      .addSelect('media.title', 'title')
      .addSelect('media.posterPath', 'posterPath')
      .addSelect('COUNT(*) OVER()', 'totalCount')
      .andWhere('media.type = :type', { type: MediaType.TV })
      .andWhere('media.nextEpisodeAirDate IS NOT NULL')
      .orderBy('media.nextEpisodeAirDate', 'ASC')
      .limit(limit)
      .offset((page - 1) * limit)
      .getRawMany();

    const total = result.length > 0 ? parseInt(result[0].totalCount) : 0;

    return {
      results: result.map((row) => ({
        id: row.id,
        title: row.title,
        posterPath: row.posterPath,
      })),
      totalPages: Math.ceil(total / limit),
      page,
      totalResults: total,
    };
  }

  /** Returns item count, rated count and average user rating per value of `dimension`, most frequent first. */
  async getDimensionStats(
    scope: LibraryScope,
    dimension: LibraryStatsDimension,
    limit: number,
  ): Promise<DimensionStat[]> {
    await this.assertScopeReady(scope);

    const role = PERSON_DIMENSION_ROLES[dimension];
    const qb = role
      ? this.createPersonsQuery(scope, role)
          .select('person.name', 'name')
          .groupBy('person.id')
      : this.createDimensionQuery(scope, dimension);

    const result: {
      name: string | number;
      count: string;
      ratedCount: string;
      averageRating: string | null;
    }[] = await qb
      .addSelect('COUNT(*)', 'count')
      .addSelect('COUNT(li."userRating")', 'ratedCount')
      .addSelect('ROUND(AVG(li."userRating"), 2)', 'averageRating')
      .orderBy('count', 'DESC')
      .addOrderBy('name', 'ASC')
      .limit(limit)
      .getRawMany();

    return result.map((row) => ({
      name: String(row.name),
      count: parseInt(row.count),
      ratedCount: parseInt(row.ratedCount),
      averageRating: this.parseNullableFloat(row.averageRating),
    }));
  }

  async getListBreakdown(scope: LibraryScope): Promise<ListBreakdown[]> {
    await this.assertScopeReady(scope);

    const qb = this.listRepository
      .createQueryBuilder('list')
      .leftJoin('list.listMediaItems', 'lmi')
      .select('list.name', 'name')
      .addSelect('COUNT(lmi.id)', 'itemCount')
      .addSelect('COUNT(lmi.userRating)', 'ratedCount')
      .addSelect('ROUND(AVG(lmi.userRating), 2)', 'averageRating')
      .where('list.userId = :userId', { userId: scope.userId })
      .andWhere('list.status = :status', { status: ListStatus.COMPLETED })
      .groupBy('list.id')
      .orderBy('list.createdAt', 'DESC');

    if (scope.listId) {
      qb.andWhere('list.id = :listId', { listId: scope.listId });
    }

    const result: {
      name: string;
      itemCount: string;
      ratedCount: string;
      averageRating: string | null;
    }[] = await qb.getRawMany();

    return result.map((row) => ({
      name: row.name,
      itemCount: parseInt(row.itemCount),
      ratedCount: parseInt(row.ratedCount),
      averageRating: this.parseNullableFloat(row.averageRating),
    }));
  }

  async getRatingSummary(scope: LibraryScope): Promise<RatingSummary> {
    await this.assertScopeReady(scope);

    const [result]: {
      total: string;
      ratedCount: string;
      averageRating: string | null;
    }[] = await this.createLibraryQuery(scope)
      .select('COUNT(*)', 'total')
      .addSelect('COUNT(li."userRating")', 'ratedCount')
      .addSelect('ROUND(AVG(li."userRating"), 2)', 'averageRating')
      .getRawMany();

    return {
      total: parseInt(result.total),
      ratedCount: parseInt(result.ratedCount),
      averageRating: this.parseNullableFloat(result.averageRating),
    };
  }

  async getRatedTitles(
    scope: LibraryScope,
    order: RatedTitlesOrder,
    limit: number,
  ): Promise<RatedTitle[]> {
    await this.assertScopeReady(scope);

    const qb = this.createLibraryQuery(scope)
      .select('media.tmdbId', 'tmdbId')
      .addSelect('media.title', 'title')
      .addSelect('media.type', 'type')
      .addSelect('media.year', 'year')
      .addSelect('li."userRating"', 'userRating')
      .addSelect('li."dateRated"::text', 'dateRated')
      .andWhere('li."userRating" IS NOT NULL')
      .limit(limit);

    if (order === RatedTitlesOrder.RECENT) {
      qb.andWhere('li."dateRated" IS NOT NULL')
        .orderBy('li."dateRated"', 'DESC')
        .addOrderBy('li."userRating"', 'DESC');
    } else {
      qb.orderBy(
        'li."userRating"',
        order === RatedTitlesOrder.TOP ? 'DESC' : 'ASC',
      ).addOrderBy('li."dateRated"', 'DESC', 'NULLS LAST');
    }

    const result: {
      tmdbId: number | null;
      title: string;
      type: MediaType;
      year: number | null;
      userRating: number;
      dateRated: string | null;
    }[] = await qb.getRawMany();

    return result;
  }

  /** Returns rated count, average rating and top genres per year of `dateRated` and for the last `recentMonths` months. */
  async getRatingTrends(
    scope: LibraryScope,
    genresLimit: number,
    recentMonths: number,
  ): Promise<RatingTrends> {
    await this.assertScopeReady(scope);

    const [byYear, recent] = await Promise.all([
      this.getRatingPeriods(
        scope,
        `EXTRACT(YEAR FROM li."dateRated")::int::text`,
        genresLimit,
      ),
      this.getRatingPeriods(scope, `'recent'`, genresLimit, recentMonths),
    ]);

    return {
      byYear,
      recent: recent[0]
        ? { ...recent[0], period: `last ${recentMonths} months` }
        : null,
    };
  }

  /** Builds a query over the scope's media items, one row per item, joined as `media` with its rating as `li`. */
  createLibraryQuery(scope: LibraryScope): SelectQueryBuilder<ObjectLiteral> {
    const itemsQuery = this.listMediaItemsRepository
      .createQueryBuilder('lmi')
      .innerJoin('lmi.list', 'list')
      .distinctOn(['lmi.mediaItemId'])
      .select('lmi.mediaItemId', 'mediaItemId')
      .addSelect('lmi.userRating', 'userRating')
      .addSelect('lmi.dateRated', 'dateRated')
      .where('list.userId = :userId', { userId: scope.userId })
      .andWhere('list.status = :completedStatus', {
        completedStatus: ListStatus.COMPLETED,
      })
      .orderBy('lmi.mediaItemId')
      .addOrderBy('lmi.userRating IS NULL')
      .addOrderBy('lmi.dateRated', 'DESC', 'NULLS LAST')
      .addOrderBy('lmi.userRating', 'DESC');

    if (scope.listId) {
      itemsQuery.andWhere('lmi.listId = :listId', { listId: scope.listId });
    }

    return this.listMediaItemsRepository.manager
      .createQueryBuilder()
      .from(`(${itemsQuery.getQuery()})`, 'li')
      .innerJoin(MediaItem, 'media', 'media.id = li."mediaItemId"')
      .setParameters(itemsQuery.getParameters());
  }

  private createPersonsQuery(scope: LibraryScope, role: PersonRole) {
    return this.createLibraryQuery(scope)
      .innerJoin(
        MediaPerson,
        'mp',
        'mp.mediaItemId = media.id AND mp.role = :role',
        { role },
      )
      .innerJoin(Person, 'person', 'person.id = mp.personId');
  }

  private createDimensionQuery(
    scope: LibraryScope,
    dimension: LibraryStatsDimension,
  ) {
    const qb = this.createLibraryQuery(scope);
    const arrayColumn = ARRAY_DIMENSION_COLUMNS[dimension];

    if (arrayColumn) {
      return qb.select(`unnest(${arrayColumn})`, 'name').groupBy('name');
    }

    if (dimension === LibraryStatsDimension.DECADE) {
      return qb
        .select('FLOOR(media.year / 10) * 10', 'name')
        .andWhere('media.year IS NOT NULL')
        .groupBy('name');
    }

    return qb
      .select('media.originalLanguage', 'name')
      .andWhere('media.originalLanguage IS NOT NULL')
      .groupBy('name');
  }

  private async getCountsRecord(
    scope: LibraryScope,
    keyExpression: string,
    limit?: number,
  ): Promise<Record<string, number>> {
    await this.assertScopeReady(scope);

    const qb = this.createLibraryQuery(scope)
      .select(keyExpression, 'key')
      .addSelect('COUNT(*)', 'count')
      .groupBy('key')
      .orderBy('count', 'DESC');

    if (limit) {
      qb.limit(limit);
    }

    const result: { key: string; count: string }[] = await qb.getRawMany();

    return result.reduce(
      (acc, { key, count }) => {
        acc[key] = parseInt(count);
        return acc;
      },
      {} as Record<string, number>,
    );
  }

  private async getRatingPeriods(
    scope: LibraryScope,
    periodExpression: string,
    genresLimit: number,
    sinceMonths?: number,
  ): Promise<RatingTrend[]> {
    const createRatedQuery = () => {
      const qb = this.createLibraryQuery(scope)
        .andWhere('li."userRating" IS NOT NULL')
        .andWhere('li."dateRated" IS NOT NULL');

      if (sinceMonths) {
        qb.andWhere(
          `li."dateRated" >= CURRENT_DATE - make_interval(months => :sinceMonths)`,
          { sinceMonths },
        );
      }

      return qb;
    };

    const [periods, genres]: [
      { period: string; ratedCount: string; averageRating: string | null }[],
      { period: string; genre: string }[],
    ] = await Promise.all([
      createRatedQuery()
        .select(periodExpression, 'period')
        .addSelect('COUNT(*)', 'ratedCount')
        .addSelect('ROUND(AVG(li."userRating"), 2)', 'averageRating')
        .groupBy('period')
        .orderBy('period', 'ASC')
        .getRawMany(),
      createRatedQuery()
        .select(periodExpression, 'period')
        .addSelect('unnest(media.genres)', 'genre')
        .addSelect('COUNT(*)', 'count')
        .groupBy('period')
        .addGroupBy('genre')
        .orderBy('period', 'ASC')
        .addOrderBy('count', 'DESC')
        .addOrderBy('genre', 'ASC')
        .getRawMany(),
    ]);

    return periods.map((row) => ({
      period: row.period,
      ratedCount: parseInt(row.ratedCount),
      averageRating: this.parseNullableFloat(row.averageRating),
      topGenres: genres
        .filter((genreRow) => genreRow.period === row.period)
        .slice(0, genresLimit)
        .map((genreRow) => genreRow.genre),
    }));
  }

  private async assertScopeReady(scope: LibraryScope) {
    if (!scope.listId) {
      return;
    }

    const list = await this.listService.findOne(scope.listId, scope.userId);
    this.listService.checkListStatus(list);
  }

  private parseNullableFloat(value: string | null): number | null {
    return value === null ? null : parseFloat(value);
  }
}
