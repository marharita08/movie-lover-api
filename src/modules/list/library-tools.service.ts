import { Injectable } from '@nestjs/common';
import { ObjectLiteral, SelectQueryBuilder } from 'typeorm';

import { ListStatus, MediaType } from 'src/entities';
import { TraceCalls } from 'src/tracing/trace-calls.decorator';
import { escapeLikePattern, toWordMatchPattern } from 'src/utils';

import {
  CheckInLibraryDto,
  LibraryItem,
  LibraryProfile,
  LibraryQueryResult,
  LibrarySortField,
  LibraryStatsDimension,
  LibraryTheme,
  QueryLibraryDto,
  RatedTitlesOrder,
  RatingTrends,
  SortOrder,
  TasteData,
  TasteDataLimits,
  ThemeTitle,
} from './dto';
import { ListAnalyticsService } from './list-analytics.service';
import {
  LIBRARY_PROFILE_DIMENSION_LIMIT,
  LIBRARY_PROFILE_KEYWORD_LIMIT,
  LIBRARY_PROFILE_TITLES_LIMIT,
  RATING_TREND_GENRES_LIMIT,
  RATING_TREND_RECENT_MONTHS,
} from './const/library-profile-limits';

const SORT_COLUMNS: Record<LibrarySortField, string> = {
  [LibrarySortField.USER_RATING]: 'li."userRating"',
  [LibrarySortField.DATE_RATED]: 'li."dateRated"',
  [LibrarySortField.YEAR]: 'media.year',
  [LibrarySortField.TITLE]: 'media.title',
  [LibrarySortField.IMDB_RATING]: 'media.imdbRating',
};

const OWNER_LIST_CONDITION =
  'l."userId" = :ownerId AND l.status = :ownerListStatus';

const LIST_NAMES_EXPRESSION = `ARRAY(
  SELECT l.name FROM "list_media_item" lmi_names
  INNER JOIN "list" l ON l.id = lmi_names."listId"
  WHERE lmi_names."mediaItemId" = media.id AND ${OWNER_LIST_CONDITION}
  ORDER BY l.name
)`;

@Injectable()
@TraceCalls()
export class LibraryToolsService {
  constructor(private readonly listAnalyticsService: ListAnalyticsService) {}

  async getLibraryProfile(userId: string): Promise<LibraryProfile> {
    const scope = { userId };
    const analytics = this.listAnalyticsService;
    const dimensionStats = (dimension: LibraryStatsDimension, limit: number) =>
      analytics.getDimensionStats(scope, dimension, limit);
    const ratedTitles = (order: RatedTitlesOrder) =>
      analytics.getRatedTitles(scope, order, LIBRARY_PROFILE_TITLES_LIMIT);

    const [
      summary,
      lists,
      genres,
      directors,
      actors,
      countries,
      decades,
      languages,
      keywords,
      topRated,
      lowestRated,
      recentlyRated,
    ] = await Promise.all([
      analytics.getRatingSummary(scope),
      analytics.getListBreakdown(scope),
      dimensionStats(
        LibraryStatsDimension.GENRE,
        LIBRARY_PROFILE_DIMENSION_LIMIT,
      ),
      dimensionStats(
        LibraryStatsDimension.DIRECTOR,
        LIBRARY_PROFILE_DIMENSION_LIMIT,
      ),
      dimensionStats(
        LibraryStatsDimension.ACTOR,
        LIBRARY_PROFILE_DIMENSION_LIMIT,
      ),
      dimensionStats(
        LibraryStatsDimension.COUNTRY,
        LIBRARY_PROFILE_DIMENSION_LIMIT,
      ),
      dimensionStats(
        LibraryStatsDimension.DECADE,
        LIBRARY_PROFILE_DIMENSION_LIMIT,
      ),
      dimensionStats(
        LibraryStatsDimension.LANGUAGE,
        LIBRARY_PROFILE_DIMENSION_LIMIT,
      ),
      dimensionStats(
        LibraryStatsDimension.KEYWORD,
        LIBRARY_PROFILE_KEYWORD_LIMIT,
      ),
      ratedTitles(RatedTitlesOrder.TOP),
      ratedTitles(RatedTitlesOrder.LOWEST),
      ratedTitles(RatedTitlesOrder.RECENT),
    ]);

    return {
      summary,
      lists,
      genres,
      directors,
      actors,
      countries,
      decades,
      languages,
      keywords,
      topRated,
      lowestRated,
      recentlyRated,
    };
  }

  async getTasteData(
    userId: string,
    limits: TasteDataLimits,
  ): Promise<TasteData> {
    const scope = { userId };
    const analytics = this.listAnalyticsService;

    const [summary, favoriteTitles, genres, keywords, directors] =
      await Promise.all([
        analytics.getRatingSummary(scope),
        analytics.getRatedTitles(scope, RatedTitlesOrder.TOP, limits.titles),
        analytics.getDimensionStats(
          scope,
          LibraryStatsDimension.GENRE,
          limits.genres,
        ),
        analytics.getDimensionStats(
          scope,
          LibraryStatsDimension.KEYWORD,
          limits.keywords,
        ),
        analytics.getDimensionStats(
          scope,
          LibraryStatsDimension.DIRECTOR,
          limits.directors,
        ),
      ]);

    return {
      averageRating: summary.averageRating,
      favoriteTitles,
      genres,
      keywords,
      directors,
    };
  }

  /** Returns all titles from the user's lists that match any theme keyword, every theme genre and the theme country. */
  async getThemeTitles(
    userId: string,
    theme: LibraryTheme,
  ): Promise<ThemeTitle[]> {
    const qb = this.listAnalyticsService
      .createLibraryQuery({ userId })
      .select('media.tmdbId', 'tmdbId')
      .addSelect('media.title', 'title')
      .addSelect('media.type', 'type')
      .addSelect('media.year', 'year')
      .addSelect('media.genres', 'genres')
      .addSelect('media.keywords', 'keywords')
      .addSelect('li."userRating"', 'userRating')
      .orderBy('media.title', 'ASC');

    if (theme.keywords.length > 0) {
      qb.andWhere(
        'EXISTS (SELECT 1 FROM unnest(media.keywords) AS value WHERE value ~* ANY(:themeKeywords))',
        { themeKeywords: theme.keywords.map(toWordMatchPattern) },
      );
    }

    theme.genres.forEach((genre, index) => {
      const parameter = `themeGenre${index}`;
      qb.andWhere(this.arrayContainsCondition('media.genres', parameter), {
        [parameter]: genre,
      });
    });

    if (theme.country) {
      this.applyCountryFilter(qb, theme.country);
    }

    return qb.getRawMany<ThemeTitle>();
  }

  async getRatingTrends(userId: string): Promise<RatingTrends> {
    return this.listAnalyticsService.getRatingTrends(
      { userId },
      RATING_TREND_GENRES_LIMIT,
      RATING_TREND_RECENT_MONTHS,
    );
  }

  async queryLibrary(
    userId: string,
    filters: QueryLibraryDto,
  ): Promise<LibraryQueryResult> {
    const {
      sortBy = LibrarySortField.USER_RATING,
      sortOrder = SortOrder.DESC,
      limit = 20,
      offset = 0,
    } = filters;

    const qb = this.createItemsQuery(userId)
      .addSelect('COUNT(*) OVER()', 'totalCount')
      .orderBy(
        SORT_COLUMNS[sortBy],
        sortOrder === SortOrder.ASC ? 'ASC' : 'DESC',
        'NULLS LAST',
      )
      .addOrderBy('media.title', 'ASC')
      .limit(limit)
      .offset(offset);

    this.applyFilters(qb, filters);

    const rows: (LibraryItemRow & { totalCount: string })[] =
      await qb.getRawMany();
    const totalResults = rows.length > 0 ? parseInt(rows[0].totalCount) : 0;
    const end = offset + rows.length;

    return {
      results: rows.map((row) => this.toLibraryItem(row)),
      totalResults,
      nextOffset: end < totalResults ? end : null,
    };
  }

  async checkInLibrary(
    userId: string,
    dto: CheckInLibraryDto,
  ): Promise<LibraryItem[]> {
    const rows: LibraryItemRow[] = await this.createItemsQuery(userId)
      .andWhere('media.tmdbId IN (:...tmdbIds)', { tmdbIds: dto.tmdbIds })
      .orderBy('media.title', 'ASC')
      .getRawMany();

    return rows.map((row) => this.toLibraryItem(row));
  }

  private createItemsQuery(userId: string) {
    return this.listAnalyticsService
      .createLibraryQuery({ userId })
      .select('media.tmdbId', 'tmdbId')
      .addSelect('media.title', 'title')
      .addSelect('media.type', 'type')
      .addSelect('media.year', 'year')
      .addSelect('media.genres', 'genres')
      .addSelect('media.originalLanguage', 'originalLanguage')
      .addSelect('media.collectionName', 'collectionName')
      .addSelect('media.imdbRating', 'imdbRating')
      .addSelect('li."userRating"', 'userRating')
      .addSelect('li."dateRated"::text', 'dateRated')
      .addSelect(LIST_NAMES_EXPRESSION, 'lists')
      .setParameters({
        ownerId: userId,
        ownerListStatus: ListStatus.COMPLETED,
      });
  }

  private applyFilters(
    qb: SelectQueryBuilder<ObjectLiteral>,
    filters: QueryLibraryDto,
  ) {
    if (filters.list) {
      qb.andWhere(
        `EXISTS (
          SELECT 1 FROM "list_media_item" lmi_filter
          INNER JOIN "list" l ON l.id = lmi_filter."listId"
          WHERE lmi_filter."mediaItemId" = media.id AND ${OWNER_LIST_CONDITION}
            AND LOWER(l.name) = LOWER(:listName)
        )`,
        { listName: filters.list },
      );
    }

    if (filters.genre) {
      qb.andWhere(this.arrayContainsCondition('media.genres', 'genre'), {
        genre: filters.genre,
      });
    }

    if (filters.company) {
      qb.andWhere(this.arrayWordMatchCondition('media.companies', 'company'), {
        company: toWordMatchPattern(filters.company),
      });
    }

    if (filters.keyword) {
      qb.andWhere(this.arrayWordMatchCondition('media.keywords', 'keyword'), {
        keyword: toWordMatchPattern(filters.keyword),
      });
    }

    if (filters.country) {
      this.applyCountryFilter(qb, filters.country);
    }

    if (filters.person) {
      qb.andWhere(
        `EXISTS (
          SELECT 1 FROM "media_person" mp_filter
          INNER JOIN "person" p ON p.id = mp_filter."personId"
          WHERE mp_filter."mediaItemId" = media.id
            AND LOWER(p.name) = LOWER(:person)
        )`,
        { person: filters.person },
      );
    }

    if (filters.collection) {
      qb.andWhere('media.collectionName ILIKE :collection', {
        collection: `%${escapeLikePattern(filters.collection)}%`,
      });
    }

    if (filters.minRating) {
      qb.andWhere('li."userRating" >= :minRating', {
        minRating: filters.minRating,
      });
    }

    if (filters.maxRating) {
      qb.andWhere('li."userRating" <= :maxRating', {
        maxRating: filters.maxRating,
      });
    }

    if (filters.yearFrom) {
      qb.andWhere('media.year >= :yearFrom', { yearFrom: filters.yearFrom });
    }

    if (filters.yearTo) {
      qb.andWhere('media.year <= :yearTo', { yearTo: filters.yearTo });
    }

    if (filters.type) {
      qb.andWhere('media.type = :type', { type: filters.type });
    }
  }

  private applyCountryFilter(
    qb: SelectQueryBuilder<ObjectLiteral>,
    country: string,
  ) {
    qb.andWhere(this.arrayContainsCondition('media.countries', 'country'), {
      country,
    });
  }

  private arrayContainsCondition(column: string, parameter: string): string {
    return `EXISTS (SELECT 1 FROM unnest(${column}) AS value WHERE LOWER(value) = LOWER(:${parameter}))`;
  }

  private arrayWordMatchCondition(column: string, parameter: string): string {
    return `EXISTS (SELECT 1 FROM unnest(${column}) AS value WHERE value ~* :${parameter})`;
  }

  private toLibraryItem(row: LibraryItemRow): LibraryItem {
    return {
      tmdbId: row.tmdbId,
      title: row.title,
      type: row.type,
      year: row.year,
      genres: row.genres,
      originalLanguage: row.originalLanguage,
      collectionName: row.collectionName,
      imdbRating: row.imdbRating === null ? null : parseFloat(row.imdbRating),
      userRating: row.userRating,
      dateRated: row.dateRated,
      lists: row.lists,
    };
  }
}

interface LibraryItemRow {
  tmdbId: number | null;
  title: string;
  type: MediaType;
  year: number | null;
  genres: string[];
  originalLanguage: string | null;
  collectionName: string | null;
  imdbRating: string | null;
  userRating: number | null;
  dateRated: string | null;
  lists: string[];
}
