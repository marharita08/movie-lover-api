import { Test, TestingModule } from '@nestjs/testing';

import { ListStatus, MediaType } from 'src/entities';

import {
  LibrarySortField,
  LibraryStatsDimension,
  RatedTitlesOrder,
  SortOrder,
} from './dto';
import { LibraryToolsService } from './library-tools.service';
import { ListAnalyticsService } from './list-analytics.service';
import {
  LIBRARY_PROFILE_DIMENSION_LIMIT,
  LIBRARY_PROFILE_KEYWORD_LIMIT,
  LIBRARY_PROFILE_TITLES_LIMIT,
} from './const/library-profile-limits';

const QUERY_BUILDER_METHODS = [
  'select',
  'addSelect',
  'andWhere',
  'orderBy',
  'addOrderBy',
  'limit',
  'setParameters',
] as const;

type MockQueryBuilder = Record<
  (typeof QUERY_BUILDER_METHODS)[number],
  jest.Mock
> & { getRawMany: jest.Mock };

const makeQueryBuilder = (rawResult: unknown[] = []): MockQueryBuilder => {
  const qb = {
    getRawMany: jest.fn().mockResolvedValue(rawResult),
  } as unknown as MockQueryBuilder;

  QUERY_BUILDER_METHODS.forEach((method) => {
    qb[method] = jest.fn().mockReturnValue(qb);
  });

  return qb;
};

const makeRow = (overrides = {}) => ({
  tmdbId: 438631,
  title: 'Dune',
  type: MediaType.MOVIE,
  year: 2021,
  genres: ['Sci-Fi'],
  originalLanguage: 'en',
  collectionName: 'Dune Collection',
  imdbRating: '8.0',
  userRating: 9,
  dateRated: '2024-01-10',
  lists: ['Ratings', 'Watchlist'],
  ...overrides,
});

const mockListAnalyticsService = () => ({
  createLibraryQuery: jest.fn(),
  getRatingSummary: jest.fn().mockResolvedValue({ total: 0 }),
  getListBreakdown: jest.fn().mockResolvedValue([{ name: 'Ratings' }]),
  getDimensionStats: jest.fn().mockResolvedValue([]),
  getRatedTitles: jest.fn().mockResolvedValue([]),
});

describe('LibraryToolsService', () => {
  let service: LibraryToolsService;
  let analytics: ReturnType<typeof mockListAnalyticsService>;

  const mockItemsQuery = (rows: unknown[] = []) => {
    const qb = makeQueryBuilder(rows);
    analytics.createLibraryQuery.mockReturnValue(qb);
    return qb;
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        LibraryToolsService,
        { provide: ListAnalyticsService, useFactory: mockListAnalyticsService },
      ],
    }).compile();

    service = module.get(LibraryToolsService);
    analytics = module.get(ListAnalyticsService);
  });

  afterEach(() => jest.clearAllMocks());

  describe('getLibraryProfile', () => {
    it('should collect user-wide aggregates', async () => {
      const result = await service.getLibraryProfile('user-uuid');

      const scope = { userId: 'user-uuid' };
      expect(result.lists).toEqual([{ name: 'Ratings' }]);
      expect(analytics.getRatingSummary).toHaveBeenCalledWith(scope);
      expect(analytics.getDimensionStats).toHaveBeenCalledWith(
        scope,
        LibraryStatsDimension.GENRE,
        LIBRARY_PROFILE_DIMENSION_LIMIT,
      );
      expect(analytics.getDimensionStats).toHaveBeenCalledWith(
        scope,
        LibraryStatsDimension.KEYWORD,
        LIBRARY_PROFILE_KEYWORD_LIMIT,
      );
      expect(analytics.getDimensionStats).toHaveBeenCalledTimes(
        Object.values(LibraryStatsDimension).length,
      );
      Object.values(RatedTitlesOrder).forEach((order) =>
        expect(analytics.getRatedTitles).toHaveBeenCalledWith(
          scope,
          order,
          LIBRARY_PROFILE_TITLES_LIMIT,
        ),
      );
    });
  });

  describe('queryLibrary', () => {
    it('should scope query to the user and map rows', async () => {
      const qb = mockItemsQuery([{ ...makeRow(), totalCount: '7' }]);

      const result = await service.queryLibrary('user-uuid', {});

      expect(analytics.createLibraryQuery).toHaveBeenCalledWith({
        userId: 'user-uuid',
      });
      expect(qb.setParameters).toHaveBeenCalledWith({
        ownerId: 'user-uuid',
        ownerListStatus: ListStatus.COMPLETED,
      });
      expect(qb.orderBy).toHaveBeenCalledWith(
        'li."userRating"',
        'DESC',
        'NULLS LAST',
      );
      expect(qb.limit).toHaveBeenCalledWith(20);
      expect(qb.andWhere).not.toHaveBeenCalled();
      expect(result).toEqual({
        results: [{ ...makeRow(), imdbRating: 8 }],
        totalResults: 7,
      });
    });

    it('should apply sort and limit', async () => {
      const qb = mockItemsQuery();

      const result = await service.queryLibrary('user-uuid', {
        sortBy: LibrarySortField.YEAR,
        sortOrder: SortOrder.ASC,
        limit: 5,
      });

      expect(result).toEqual({ results: [], totalResults: 0 });
      expect(qb.orderBy).toHaveBeenCalledWith(
        'media.year',
        'ASC',
        'NULLS LAST',
      );
      expect(qb.limit).toHaveBeenCalledWith(5);
    });

    it('should apply every filter as a parameterized condition', async () => {
      const qb = mockItemsQuery();

      await service.queryLibrary('user-uuid', {
        list: 'Watchlist',
        genre: 'Drama',
        person: 'Tim Burton',
        company: 'Pixar',
        keyword: 'desert',
        collection: 'Dune',
        minRating: 7,
        maxRating: 9,
        yearFrom: 1990,
        yearTo: 2000,
        type: MediaType.MOVIE,
      });

      const parameters = qb.andWhere.mock.calls.map(
        ([, params]: [string, Record<string, unknown>]) => params,
      );
      expect(parameters).toEqual([
        { listName: 'Watchlist' },
        { genre: 'Drama' },
        { company: 'Pixar' },
        { keyword: 'desert' },
        { person: 'Tim Burton' },
        { collection: '%Dune%' },
        { minRating: 7 },
        { maxRating: 9 },
        { yearFrom: 1990 },
        { yearTo: 2000 },
        { type: MediaType.MOVIE },
      ]);
    });

    it('should keep null imdb rating', async () => {
      mockItemsQuery([{ ...makeRow({ imdbRating: null }), totalCount: '1' }]);

      const result = await service.queryLibrary('user-uuid', {});

      expect(result.results[0].imdbRating).toBeNull();
    });
  });

  describe('checkInLibrary', () => {
    it('should return library items matching tmdb ids', async () => {
      const qb = mockItemsQuery([makeRow()]);

      const result = await service.checkInLibrary('user-uuid', {
        tmdbIds: [438631, 162],
      });

      expect(qb.andWhere).toHaveBeenCalledWith(
        'media.tmdbId IN (:...tmdbIds)',
        { tmdbIds: [438631, 162] },
      );
      expect(result).toEqual([{ ...makeRow(), imdbRating: 8 }]);
    });
  });
});
