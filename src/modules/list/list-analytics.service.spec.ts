import { BadRequestException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';

import {
  List,
  ListMediaItem,
  ListStatus,
  MediaItem,
  MediaPerson,
  MediaType,
  PersonRole,
} from 'src/entities';

import { LibraryStatsDimension, RatedTitlesOrder } from './dto';
import { ListService } from './list.service';
import { ListAnalyticsService } from './list-analytics.service';

const QUERY_BUILDER_METHODS = [
  'innerJoin',
  'leftJoin',
  'distinctOn',
  'select',
  'addSelect',
  'where',
  'andWhere',
  'having',
  'groupBy',
  'orderBy',
  'addOrderBy',
  'limit',
  'offset',
  'from',
  'setParameters',
] as const;

type MockQueryBuilder = Record<
  (typeof QUERY_BUILDER_METHODS)[number],
  jest.Mock
> & {
  getRawMany: jest.Mock;
  getQuery: jest.Mock;
  getParameters: jest.Mock;
};

const makeQueryBuilder = (rawResult: unknown[] = []): MockQueryBuilder => {
  const qb = {
    getRawMany: jest.fn().mockResolvedValue(rawResult),
    getQuery: jest.fn().mockReturnValue('items-query'),
    getParameters: jest.fn().mockReturnValue({ userId: 'user-uuid' }),
  } as unknown as MockQueryBuilder;

  QUERY_BUILDER_METHODS.forEach((method) => {
    qb[method] = jest.fn().mockReturnValue(qb);
  });

  return qb;
};

const mockListRepository = () => ({
  createQueryBuilder: jest.fn(),
});

const mockListMediaItemsRepository = () => ({
  createQueryBuilder: jest.fn(),
  manager: { createQueryBuilder: jest.fn() },
});

const mockListService = () => ({
  findOne: jest.fn(),
  checkListStatus: jest.fn(),
});

const LIST_SCOPE = { userId: 'user-uuid', listId: 'list-uuid' };
const USER_SCOPE = { userId: 'user-uuid' };

describe('ListAnalyticsService', () => {
  let service: ListAnalyticsService;
  let listRepository: ReturnType<typeof mockListRepository>;
  let listMediaItemsRepository: ReturnType<typeof mockListMediaItemsRepository>;
  let listService: ReturnType<typeof mockListService>;
  let itemsQb: MockQueryBuilder;

  const mockLibraryQuery = (rawResult: unknown[] = []) => {
    const qb = makeQueryBuilder(rawResult);
    listMediaItemsRepository.manager.createQueryBuilder.mockReturnValue(qb);
    return qb;
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ListAnalyticsService,
        { provide: getRepositoryToken(List), useFactory: mockListRepository },
        {
          provide: getRepositoryToken(ListMediaItem),
          useFactory: mockListMediaItemsRepository,
        },
        { provide: ListService, useFactory: mockListService },
      ],
    }).compile();

    service = module.get(ListAnalyticsService);
    listRepository = module.get(getRepositoryToken(List));
    listMediaItemsRepository = module.get(getRepositoryToken(ListMediaItem));
    listService = module.get(ListService);

    itemsQb = makeQueryBuilder();
    listMediaItemsRepository.createQueryBuilder.mockReturnValue(itemsQb);
    listService.findOne.mockResolvedValue({ status: ListStatus.COMPLETED });
  });

  afterEach(() => jest.clearAllMocks());

  describe('scope validation', () => {
    it('should check list ownership and status when listId is given', async () => {
      mockLibraryQuery();

      await service.getGenreAnalytics(LIST_SCOPE);

      expect(listService.findOne).toHaveBeenCalledWith(
        'list-uuid',
        'user-uuid',
      );
      expect(listService.checkListStatus).toHaveBeenCalledWith({
        status: ListStatus.COMPLETED,
      });
    });

    it('should propagate list status errors', async () => {
      listService.checkListStatus.mockImplementation(() => {
        throw new BadRequestException();
      });

      await expect(service.getGenreAnalytics(LIST_SCOPE)).rejects.toThrow(
        BadRequestException,
      );
    });

    it('should skip list checks for user-wide scope', async () => {
      mockLibraryQuery();

      await service.getGenreAnalytics(USER_SCOPE);

      expect(listService.findOne).not.toHaveBeenCalled();
    });
  });

  describe('createLibraryQuery', () => {
    it('should restrict items to completed lists of the user', () => {
      const outerQb = mockLibraryQuery();

      service.createLibraryQuery(USER_SCOPE);

      expect(itemsQb.distinctOn).toHaveBeenCalledWith(['lmi.mediaItemId']);
      expect(itemsQb.where).toHaveBeenCalledWith('list.userId = :userId', {
        userId: 'user-uuid',
      });
      expect(itemsQb.andWhere).toHaveBeenCalledWith(
        'list.status = :completedStatus',
        { completedStatus: ListStatus.COMPLETED },
      );
      expect(itemsQb.andWhere).not.toHaveBeenCalledWith(
        'lmi.listId = :listId',
        expect.anything(),
      );
      expect(outerQb.from).toHaveBeenCalledWith('(items-query)', 'li');
      expect(outerQb.innerJoin).toHaveBeenCalledWith(
        MediaItem,
        'media',
        'media.id = li."mediaItemId"',
      );
      expect(outerQb.setParameters).toHaveBeenCalledWith({
        userId: 'user-uuid',
      });
    });

    it('should restrict items to one list when listId is given', () => {
      mockLibraryQuery();

      service.createLibraryQuery(LIST_SCOPE);

      expect(itemsQb.andWhere).toHaveBeenCalledWith('lmi.listId = :listId', {
        listId: 'list-uuid',
      });
    });
  });

  describe('count records', () => {
    it('should return genre stats as record', async () => {
      const qb = mockLibraryQuery([
        { key: 'Action', count: '5' },
        { key: 'Drama', count: '3' },
      ]);

      const result = await service.getGenreAnalytics(LIST_SCOPE);

      expect(result).toEqual({ Action: 5, Drama: 3 });
      expect(qb.select).toHaveBeenCalledWith('unnest(media.genres)', 'key');
      expect(qb.limit).not.toHaveBeenCalled();
    });

    it('should return company stats limited to 40', async () => {
      const qb = mockLibraryQuery([{ key: 'Warner Bros.', count: '12' }]);

      const result = await service.getCompanyAnalytics(LIST_SCOPE);

      expect(result).toEqual({ 'Warner Bros.': 12 });
      expect(qb.limit).toHaveBeenCalledWith(40);
    });

    it('should return country, year and media type stats', async () => {
      mockLibraryQuery([{ key: 'US', count: '15' }]);
      expect(await service.getCountryAnalytics(LIST_SCOPE)).toEqual({ US: 15 });

      mockLibraryQuery([{ key: '2022', count: '4' }]);
      expect(await service.getYearsAnalytics(LIST_SCOPE)).toEqual({
        '2022': 4,
      });

      mockLibraryQuery([{ key: MediaType.MOVIE, count: '8' }]);
      expect(await service.getMediaTypeStats(LIST_SCOPE)).toEqual({
        [MediaType.MOVIE]: 8,
      });
    });
  });

  describe('getPersonsAnalytics', () => {
    it('should return paginated persons analytics', async () => {
      const qb = mockLibraryQuery([
        {
          id: 'p-uuid',
          name: 'Actor',
          profilePath: '/profile.jpg',
          itemCount: '5',
          titles: ['Movie 1', 'Movie 2'],
          totalCount: '20',
        },
      ]);

      const result = await service.getPersonsAnalytics(LIST_SCOPE, {
        role: PersonRole.ACTOR,
        page: 2,
        limit: 10,
      });

      expect(result).toEqual({
        results: [
          {
            id: 'p-uuid',
            name: 'Actor',
            profilePath: '/profile.jpg',
            itemCount: 5,
            titles: 'Movie 1, Movie 2',
          },
        ],
        totalPages: 2,
        page: 2,
        totalResults: 20,
      });
      expect(qb.innerJoin).toHaveBeenCalledWith(
        MediaPerson,
        'mp',
        'mp.mediaItemId = media.id AND mp.role = :role',
        { role: PersonRole.ACTOR },
      );
      expect(qb.offset).toHaveBeenCalledWith(10);
      expect(qb.having).not.toHaveBeenCalled();
    });

    it('should filter persons by search query', async () => {
      const qb = mockLibraryQuery();

      const result = await service.getPersonsAnalytics(LIST_SCOPE, {
        role: PersonRole.ACTOR,
        search: 'Tom',
      });

      expect(result.totalResults).toBe(0);
      expect(qb.having).toHaveBeenCalledWith(expect.any(String), {
        search: '%Tom%',
      });
    });
  });

  describe('getMediaItems', () => {
    it('should return paginated media items without internal fields', async () => {
      const qb = makeQueryBuilder([
        {
          id: 1,
          title: 'Movie',
          posterPath: '/poster.jpg',
          type: MediaType.MOVIE,
          imdbId: 'tt1234567',
          totalCount: '5',
        },
      ]);
      listMediaItemsRepository.createQueryBuilder.mockReturnValue(qb);

      const result = await service.getMediaItems('list-uuid', 'user-uuid', {
        page: 1,
        limit: 10,
      });

      expect(listService.findOne).toHaveBeenCalledWith(
        'list-uuid',
        'user-uuid',
      );
      expect(result.totalResults).toBe(5);
      expect(result.results[0]).toEqual({
        id: 1,
        title: 'Movie',
        posterPath: '/poster.jpg',
        type: MediaType.MOVIE,
        imdbId: 'tt1234567',
      });
    });

    it('should filter by search query', async () => {
      const qb = makeQueryBuilder();
      listMediaItemsRepository.createQueryBuilder.mockReturnValue(qb);

      await service.getMediaItems('list-uuid', 'user-uuid', {
        search: 'Inception',
      });

      expect(qb.andWhere).toHaveBeenCalledWith(
        'LOWER(media.title) LIKE LOWER(:search)',
        { search: '%Inception%' },
      );
    });
  });

  describe('getRatingStats', () => {
    it('should return all 10 rating slots with zeros for missing ratings', async () => {
      const qb = mockLibraryQuery([
        { rating: '8', count: '3' },
        { rating: '10', count: '1' },
      ]);

      const result = await service.getRatingStats(LIST_SCOPE, {
        genre: 'Drama',
        year: 2020,
        type: MediaType.MOVIE,
      });

      expect(Object.keys(result)).toHaveLength(10);
      expect(result[8]).toBe(3);
      expect(result[10]).toBe(1);
      expect(result[1]).toBe(0);
      expect(qb.andWhere).toHaveBeenCalledWith(':genre = ANY(media.genres)', {
        genre: 'Drama',
      });
      expect(qb.andWhere).toHaveBeenCalledWith('media.year = :year', {
        year: 2020,
      });
      expect(qb.andWhere).toHaveBeenCalledWith('media.type = :type', {
        type: MediaType.MOVIE,
      });
    });
  });

  describe('getGenres and getYears', () => {
    it('should return list of genres', async () => {
      mockLibraryQuery([{ genre: 'Action' }, { genre: 'Drama' }]);

      expect(await service.getGenres(LIST_SCOPE)).toEqual(['Action', 'Drama']);
    });

    it('should return list of years', async () => {
      mockLibraryQuery([{ year: 2022 }, { year: 2023 }]);

      expect(await service.getYears(LIST_SCOPE)).toEqual([2022, 2023]);
    });
  });

  describe('getAmountStats', () => {
    it('should return total count and runtimes', async () => {
      mockLibraryQuery([
        { total: '10', totalMoviesRuntime: '1200', totalTVShowsRuntime: '800' },
      ]);

      expect(await service.getAmountStats(LIST_SCOPE)).toEqual({
        total: 10,
        totalMoviesRuntime: '1200',
        totalTVShowsRuntime: '800',
        totalRuntime: 2000,
      });
    });
  });

  describe('getUpcomingTVShows', () => {
    it('should return paginated upcoming TV shows', async () => {
      mockLibraryQuery([
        { id: 1, title: 'TV Show', posterPath: '/poster.jpg', totalCount: '5' },
      ]);

      const result = await service.getUpcomingTVShows(LIST_SCOPE, {
        page: 1,
        limit: 10,
      });

      expect(result).toEqual({
        results: [{ id: 1, title: 'TV Show', posterPath: '/poster.jpg' }],
        totalPages: 1,
        page: 1,
        totalResults: 5,
      });
    });
  });

  describe('getDimensionStats', () => {
    it('should aggregate array dimensions with average rating', async () => {
      const qb = mockLibraryQuery([
        { name: 'desert', count: '2', ratedCount: '1', averageRating: '9.00' },
        { name: 'detective', count: '1', ratedCount: '0', averageRating: null },
      ]);

      const result = await service.getDimensionStats(
        USER_SCOPE,
        LibraryStatsDimension.KEYWORD,
        30,
      );

      expect(result).toEqual([
        { name: 'desert', count: 2, ratedCount: 1, averageRating: 9 },
        { name: 'detective', count: 1, ratedCount: 0, averageRating: null },
      ]);
      expect(qb.select).toHaveBeenCalledWith('unnest(media.keywords)', 'name');
      expect(qb.limit).toHaveBeenCalledWith(30);
    });

    it('should aggregate persons by role', async () => {
      const qb = mockLibraryQuery();

      await service.getDimensionStats(
        USER_SCOPE,
        LibraryStatsDimension.DIRECTOR,
        10,
      );

      expect(qb.innerJoin).toHaveBeenCalledWith(
        MediaPerson,
        'mp',
        'mp.mediaItemId = media.id AND mp.role = :role',
        { role: PersonRole.DIRECTOR },
      );
      expect(qb.groupBy).toHaveBeenCalledWith('person.id');
    });

    it('should convert decades to strings and skip missing years', async () => {
      const qb = mockLibraryQuery([
        { name: 2020, count: '2', ratedCount: '1', averageRating: '9.00' },
      ]);

      const result = await service.getDimensionStats(
        USER_SCOPE,
        LibraryStatsDimension.DECADE,
        10,
      );

      expect(result[0].name).toBe('2020');
      expect(qb.andWhere).toHaveBeenCalledWith('media.year IS NOT NULL');
    });

    it('should skip items without original language', async () => {
      const qb = mockLibraryQuery();

      await service.getDimensionStats(
        USER_SCOPE,
        LibraryStatsDimension.LANGUAGE,
        10,
      );

      expect(qb.select).toHaveBeenCalledWith('media.originalLanguage', 'name');
      expect(qb.andWhere).toHaveBeenCalledWith(
        'media.originalLanguage IS NOT NULL',
      );
    });
  });

  describe('getListBreakdown', () => {
    it('should return per-list counts for completed lists of the user', async () => {
      const qb = makeQueryBuilder([
        {
          name: 'Watchlist',
          itemCount: '3',
          ratedCount: '0',
          averageRating: null,
        },
      ]);
      listRepository.createQueryBuilder.mockReturnValue(qb);

      const result = await service.getListBreakdown(USER_SCOPE);

      expect(result).toEqual([
        { name: 'Watchlist', itemCount: 3, ratedCount: 0, averageRating: null },
      ]);
      expect(qb.where).toHaveBeenCalledWith('list.userId = :userId', {
        userId: 'user-uuid',
      });
      expect(qb.andWhere).not.toHaveBeenCalledWith(
        'list.id = :listId',
        expect.anything(),
      );
    });

    it('should restrict breakdown to one list when listId is given', async () => {
      const qb = makeQueryBuilder();
      listRepository.createQueryBuilder.mockReturnValue(qb);

      await service.getListBreakdown(LIST_SCOPE);

      expect(qb.andWhere).toHaveBeenCalledWith('list.id = :listId', {
        listId: 'list-uuid',
      });
    });
  });

  describe('getRatingSummary', () => {
    it('should parse totals and average rating', async () => {
      mockLibraryQuery([
        { total: '4', ratedCount: '3', averageRating: '9.00' },
      ]);

      expect(await service.getRatingSummary(USER_SCOPE)).toEqual({
        total: 4,
        ratedCount: 3,
        averageRating: 9,
      });
    });
  });

  describe('getRatedTitles', () => {
    it.each([
      [RatedTitlesOrder.TOP, 'DESC'],
      [RatedTitlesOrder.LOWEST, 'ASC'],
    ])('should order %s titles by rating %s', async (order, direction) => {
      const qb = mockLibraryQuery();

      await service.getRatedTitles(USER_SCOPE, order, 5);

      expect(qb.orderBy).toHaveBeenCalledWith('li."userRating"', direction);
      expect(qb.limit).toHaveBeenCalledWith(5);
    });

    it('should order recent titles by rating date', async () => {
      const qb = mockLibraryQuery();

      await service.getRatedTitles(USER_SCOPE, RatedTitlesOrder.RECENT, 5);

      expect(qb.andWhere).toHaveBeenCalledWith('li."dateRated" IS NOT NULL');
      expect(qb.orderBy).toHaveBeenCalledWith('li."dateRated"', 'DESC');
    });
  });
});
