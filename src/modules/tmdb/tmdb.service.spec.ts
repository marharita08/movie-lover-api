import { CACHE_MANAGER } from '@nestjs/cache-manager';
import {
  InternalServerErrorException,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import MockAdapter from 'axios-mock-adapter';

import { tmdbConfig } from 'src/config';
import { MediaType } from 'src/entities';
import { TranslationService } from 'src/modules/translation/translation.service';

import { CreditsResponseDto, DiscoverSortBy, KeywordMatchMode } from './dto';
import { TmdbService } from './tmdb.service';
import { TmdbResponseMapperService } from './tmdb-response-mapper.service';
import { DISCOVER_CACHE_TTL_MS } from './const/discover';

const mockCacheManager = () => ({
  get: jest.fn(),
  set: jest.fn(),
  del: jest.fn(),
  stores: [] as any,
});

const mockTmdbResponseMapperService = () => ({
  mapMoviesResponse: jest.fn(),
  mapMovieDetails: jest.fn(),
  mapTvShowDetails: jest.fn(),
  mapCredits: jest.fn(),
  mapPerson: jest.fn(),
  mapMovie: jest.fn(),
  mapTvShow: jest.fn(),
  mapMultiSearch: jest.fn(),
  mapTvShows: jest.fn(),
  mapPersonSearch: jest.fn(),
  mapCompanySearch: jest.fn(),
  mapCombinedCredits: jest.fn(),
  mapCollectionDetails: jest.fn(),
});

describe('TmdbService', () => {
  let service: TmdbService;
  let tmdbResponseMapperService: jest.Mocked<TmdbResponseMapperService>;
  let cacheManager: any;
  let axiosMock: MockAdapter;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        TmdbService,
        {
          provide: tmdbConfig.KEY,
          useValue: {
            token: 'test_token',
            url: 'https://api.themoviedb.org/3',
          },
        },
        { provide: CACHE_MANAGER, useFactory: mockCacheManager },
        {
          provide: TmdbResponseMapperService,
          useFactory: mockTmdbResponseMapperService,
        },
        {
          provide: TranslationService,
          useValue: { t: jest.fn((key: string) => key) },
        },
      ],
    }).compile();

    service = module.get(TmdbService);
    tmdbResponseMapperService = module.get(TmdbResponseMapperService);
    cacheManager = module.get(CACHE_MANAGER);

    axiosMock = new MockAdapter(service['http']);
  });

  afterEach(() => {
    axiosMock.reset();
    jest.clearAllMocks();
  });

  describe('discoverMovies', () => {
    const rawData = { results: [], page: 1, total_pages: 1, total_results: 0 };
    const mappedData = { results: [], page: 1, totalPages: 1, totalResults: 0 };

    it('should fetch, cache and return mapped movies response', async () => {
      cacheManager.get.mockResolvedValue(null);
      axiosMock.onGet('/discover/movie').reply(200, rawData);
      tmdbResponseMapperService.mapMoviesResponse.mockReturnValue(mappedData);

      const result = await service.discoverMovies({ page: 1 } as never);

      expect(tmdbResponseMapperService.mapMoviesResponse).toHaveBeenCalledWith(
        rawData,
      );
      expect(cacheManager.set).toHaveBeenCalled();
      expect(result).toBe(mappedData);
    });

    it('should return cached data without hitting API', async () => {
      cacheManager.get.mockResolvedValue(mappedData);

      const result = await service.discoverMovies({ page: 1 } as never);

      expect(axiosMock.history.get.length).toBe(0);
      expect(result).toBe(mappedData);
    });

    it('should not cache pages higher than 5', async () => {
      axiosMock.onGet('/discover/movie').reply(200, rawData);
      tmdbResponseMapperService.mapMoviesResponse.mockReturnValue(mappedData);

      await service.discoverMovies({ page: 6 } as never);

      expect(cacheManager.get).not.toHaveBeenCalled();
      expect(cacheManager.set).not.toHaveBeenCalled();
    });

    it('should throw InternalServerErrorException on API error', async () => {
      cacheManager.get.mockResolvedValue(null);
      axiosMock.onGet('/discover/movie').reply(500);

      await expect(service.discoverMovies({} as never)).rejects.toThrow(
        InternalServerErrorException,
      );
    });
  });

  describe('movieDetails', () => {
    it('should fetch, cache and return mapped movie details', async () => {
      const rawData = { id: 1 };
      const mappedData = { id: 1, title: 'Movie' };

      cacheManager.get.mockResolvedValue(null);
      axiosMock.onGet('/movie/1').reply(200, rawData);
      tmdbResponseMapperService.mapMovieDetails.mockReturnValue(
        mappedData as never,
      );

      const result = await service.movieDetails(1);

      expect(tmdbResponseMapperService.mapMovieDetails).toHaveBeenCalledWith(
        rawData,
      );
      expect(cacheManager.set).toHaveBeenCalledWith(
        'movie:1:en-US',
        mappedData,
      );
      expect(result).toBe(mappedData);
    });

    it('should return cached data without hitting API', async () => {
      const cachedData = { id: 1, title: 'Movie' };
      cacheManager.get.mockResolvedValue(cachedData);

      const result = await service.movieDetails(1);

      expect(cacheManager.get).toHaveBeenCalledWith('movie:1:en-US');
      expect(axiosMock.history.get.length).toBe(0);
      expect(result).toBe(cachedData);
    });

    it('should throw NotFoundException on 404', async () => {
      cacheManager.get.mockResolvedValue(null);
      axiosMock.onGet('/movie/999').reply(404, { status_message: 'Not found' });

      await expect(service.movieDetails(999)).rejects.toThrow(
        NotFoundException,
      );
    });

    it('should throw InternalServerErrorException on other errors', async () => {
      cacheManager.get.mockResolvedValue(null);
      axiosMock.onGet('/movie/1').reply(500);

      await expect(service.movieDetails(1)).rejects.toThrow(
        InternalServerErrorException,
      );
    });
  });

  describe('findMediaByImdbId', () => {
    beforeEach(() => {
      cacheManager.get.mockResolvedValue(null);
    });

    it('should return mapped movie when movie_results is not empty', async () => {
      const rawMovie = { id: 1 };
      const mappedMovie = { id: 1, title: 'Movie' };

      axiosMock
        .onGet('/find/tt1234567')
        .reply(200, { movie_results: [rawMovie], tv_results: [] });
      tmdbResponseMapperService.mapMovie.mockReturnValue(mappedMovie as never);

      const result = await service.findMediaByImdbId('tt1234567');

      expect(result).toEqual({ type: MediaType.MOVIE, data: mappedMovie });
      expect(cacheManager.set).toHaveBeenCalledWith('media:tt1234567:en-US', {
        type: MediaType.MOVIE,
        data: mappedMovie,
      });
    });

    it('should return mapped TV show when tv_results is not empty', async () => {
      const rawTvShow = { id: 2 };
      const mappedTvShow = { id: 2, name: 'Show' };

      axiosMock
        .onGet('/find/tt1234567')
        .reply(200, { movie_results: [], tv_results: [rawTvShow] });
      tmdbResponseMapperService.mapTvShow.mockReturnValue(
        mappedTvShow as never,
      );

      const result = await service.findMediaByImdbId('tt1234567');

      expect(result).toEqual({ type: MediaType.TV, data: mappedTvShow });
    });

    it('should return cached data without hitting API', async () => {
      const cachedData = {
        type: MediaType.MOVIE,
        data: { id: 1, title: 'Movie' },
      };
      cacheManager.get.mockResolvedValue(cachedData);

      const result = await service.findMediaByImdbId('tt1234567');

      expect(axiosMock.history.get.length).toBe(0);
      expect(result).toBe(cachedData);
    });

    it.each([
      ['no results found', { movie_results: [], tv_results: [] }, 200],
      ['API error', {}, 500],
    ])('should return null when %s', async (_label, responseBody, status) => {
      axiosMock.onGet('/find/tt1234567').reply(status, responseBody);

      expect(await service.findMediaByImdbId('tt1234567')).toBeNull();
    });
  });

  describe('getTVShowDetails', () => {
    it('should fetch, cache and return mapped TV show details', async () => {
      const rawData = { id: 1 };
      const mappedData = { id: 1, name: 'Show' };

      cacheManager.get.mockResolvedValue(null);
      axiosMock.onGet('/tv/1').reply(200, rawData);
      tmdbResponseMapperService.mapTvShowDetails.mockReturnValue(
        mappedData as never,
      );

      const result = await service.getTVShowDetails(1);

      expect(tmdbResponseMapperService.mapTvShowDetails).toHaveBeenCalledWith(
        rawData,
      );
      expect(cacheManager.set).toHaveBeenCalledWith('tv:1:en-US', mappedData);
      expect(result).toBe(mappedData);
    });

    it('should return cached data without hitting API', async () => {
      const cachedData = { id: 1, name: 'Show' };
      cacheManager.get.mockResolvedValue(cachedData);

      const result = await service.getTVShowDetails(1);

      expect(cacheManager.get).toHaveBeenCalledWith('tv:1:en-US');
      expect(axiosMock.history.get.length).toBe(0);
      expect(result).toBe(cachedData);
    });

    it('should throw NotFoundException on 404', async () => {
      cacheManager.get.mockResolvedValue(null);
      axiosMock.onGet('/tv/999').reply(404, { status_message: 'Not found' });

      await expect(service.getTVShowDetails(999)).rejects.toThrow(
        NotFoundException,
      );
    });

    it('should log the failed request without the token', async () => {
      const logError = jest
        .spyOn(Logger.prototype, 'error')
        .mockImplementation(() => undefined);
      cacheManager.get.mockResolvedValue(null);
      axiosMock.onGet('/tv/999').reply(404, { status_message: 'Not found' });

      await expect(service.getTVShowDetails(999)).rejects.toThrow(
        NotFoundException,
      );

      expect(logError).toHaveBeenCalledWith(
        'Error getting TV show details 999: GET /tv/999 → 404: Not found',
        expect.any(String),
      );
      expect(JSON.stringify(logError.mock.calls)).not.toContain('test_token');
      logError.mockRestore();
    });

    it('should throw InternalServerErrorException on other errors', async () => {
      cacheManager.get.mockResolvedValue(null);
      axiosMock.onGet('/tv/1').reply(500);

      await expect(service.getTVShowDetails(1)).rejects.toThrow(
        InternalServerErrorException,
      );
    });
  });

  describe('getMovieCredits', () => {
    it('should fetch, cache and return mapped credits', async () => {
      const rawCredits = { id: 1, cast: [], crew: [] };
      const mappedCredits = { id: 1, cast: [], crew: [] };

      cacheManager.get.mockResolvedValue(null);
      axiosMock.onGet('/movie/1/credits').reply(200, rawCredits);
      tmdbResponseMapperService.mapCredits.mockReturnValue(mappedCredits);

      const result = await service.getMovieCredits(1);

      expect(cacheManager.set).toHaveBeenCalledWith(
        'movie-credits:1:en-US',
        mappedCredits,
      );
      expect(result).toBe(mappedCredits);
    });

    it('should return cached data without hitting API', async () => {
      const cachedData = { id: 1, cast: [], crew: [] };
      cacheManager.get.mockResolvedValue(cachedData);

      expect(await service.getMovieCredits(1)).toBe(cachedData);
      expect(axiosMock.history.get.length).toBe(0);
    });

    it('should return null on error', async () => {
      cacheManager.get.mockResolvedValue(null);
      axiosMock.onGet('/movie/1/credits').reply(500);

      expect(await service.getMovieCredits(1)).toBeNull();
    });
  });

  describe('getTVShowCredits', () => {
    it('should fetch, cache and return mapped credits', async () => {
      const rawCredits = { id: 1, cast: [], crew: [] };
      const mappedCredits = { id: 1, cast: [], crew: [] };

      cacheManager.get.mockResolvedValue(null);
      axiosMock.onGet('/tv/1/aggregate_credits').reply(200, rawCredits);
      tmdbResponseMapperService.mapCredits.mockReturnValue(mappedCredits);

      const result = await service.getTVShowCredits(1);

      expect(cacheManager.set).toHaveBeenCalledWith(
        'tv-credits:1:en-US',
        mappedCredits,
      );
      expect(result).toBe(mappedCredits);
    });

    it('should return cached data without hitting API', async () => {
      const cachedData = { id: 1, cast: [], crew: [] };
      cacheManager.get.mockResolvedValue(cachedData);

      expect(await service.getTVShowCredits(1)).toBe(cachedData);
      expect(axiosMock.history.get.length).toBe(0);
    });

    it('should return null on error', async () => {
      cacheManager.get.mockResolvedValue(null);
      axiosMock.onGet('/tv/1/aggregate_credits').reply(500);

      expect(await service.getTVShowCredits(1)).toBeNull();
    });
  });

  describe('getPerson', () => {
    it('should fetch, cache and return mapped person', async () => {
      const rawPerson = { id: 1, name: 'Actor' };
      const mappedPerson = { id: 1, name: 'Actor' };

      cacheManager.get.mockResolvedValue(null);
      axiosMock.onGet('/person/1').reply(200, rawPerson);
      tmdbResponseMapperService.mapPerson.mockReturnValue(
        mappedPerson as never,
      );

      const result = await service.getPerson(1);

      expect(cacheManager.set).toHaveBeenCalledWith(
        'person:1:en-US',
        mappedPerson,
      );
      expect(result).toBe(mappedPerson);
    });

    it('should return cached data without hitting API', async () => {
      const cachedData = { id: 1, name: 'Actor' };
      cacheManager.get.mockResolvedValue(cachedData);

      expect(await service.getPerson(1)).toBe(cachedData);
      expect(axiosMock.history.get.length).toBe(0);
    });

    it('should throw NotFoundException on 404', async () => {
      cacheManager.get.mockResolvedValue(null);
      axiosMock
        .onGet('/person/999')
        .reply(404, { status_message: 'Not found' });

      await expect(service.getPerson(999)).rejects.toThrow(NotFoundException);
    });

    it('should throw InternalServerErrorException on other errors', async () => {
      cacheManager.get.mockResolvedValue(null);
      axiosMock.onGet('/person/1').reply(500);

      await expect(service.getPerson(1)).rejects.toThrow(
        InternalServerErrorException,
      );
    });
  });

  describe('multiSearch', () => {
    it('should fetch and return mapped multi-search results', async () => {
      const rawData = {
        page: 1,
        total_pages: 1,
        total_results: 1,
        results: [{ id: 1 }],
      };
      const mappedData = {
        page: 1,
        totalPages: 1,
        totalResults: 1,
        results: [{ id: 1 }],
      };

      axiosMock.onGet('/search/multi').reply(200, rawData);
      tmdbResponseMapperService.mapMultiSearch = jest
        .fn()
        .mockReturnValue(mappedData);

      const result = await service.multiSearch({
        query: 'test',
        page: 1,
      } as never);

      expect(tmdbResponseMapperService.mapMultiSearch).toHaveBeenCalledWith(
        rawData,
      );
      expect(result).toBe(mappedData);
    });

    it('should convert camelCase query params to snake_case', async () => {
      axiosMock.onGet('/search/multi').reply((config) => {
        expect(config.params).toMatchObject({
          query: 'test',
          page: 2,
          include_adult: false,
          language: 'en-US',
        });
        return [
          200,
          { page: 1, total_pages: 1, total_results: 0, results: [] },
        ];
      });
      tmdbResponseMapperService.mapMultiSearch = jest.fn().mockReturnValue({});

      await service.multiSearch({
        query: 'test',
        page: 2,
        includeAdult: false,
      } as never);
    });

    it('should throw InternalServerErrorException on API error', async () => {
      axiosMock.onGet('/search/multi').reply(500);

      await expect(
        service.multiSearch({ query: 'test', page: 1 } as never),
      ).rejects.toThrow(InternalServerErrorException);
    });
  });

  describe('getTopActors', () => {
    it('should return top actors sorted by order and limited to specified count', () => {
      const credits = {
        cast: [
          {
            id: 3,
            name: 'Actor C',
            order: 2,
            profilePath: null,
            character: '',
          },
          {
            id: 1,
            name: 'Actor A',
            order: 0,
            profilePath: null,
            character: '',
          },
          {
            id: 2,
            name: 'Actor B',
            order: 1,
            profilePath: null,
            character: '',
          },
        ],
      } as CreditsResponseDto;

      const result = service.getTopActors(credits, 2);

      expect(result).toHaveLength(2);
      expect(result[0].name).toBe('Actor A');
      expect(result[1].name).toBe('Actor B');
    });

    it('should return 7 actors by default', () => {
      const credits = {
        cast: Array.from({ length: 10 }, (_, i) => ({
          id: i,
          name: `Actor ${i}`,
          order: i,
          profilePath: null,
          character: '',
        })),
      } as CreditsResponseDto;

      expect(service.getTopActors(credits)).toHaveLength(7);
    });

    it.each([
      ['credits is null', null],
      ['cast is missing', {}],
    ])('should return empty array when %s', (_label, input) => {
      expect(service.getTopActors(input as never)).toEqual([]);
    });
  });

  describe('getDirectors', () => {
    it('should return only crew members with job Director', () => {
      const credits = {
        crew: [
          {
            id: 1,
            name: 'Director A',
            job: 'Director',
            profilePath: null,
            department: 'Directing',
          },
          {
            id: 2,
            name: 'Producer B',
            job: 'Producer',
            profilePath: null,
            department: 'Production',
          },
          {
            id: 3,
            name: 'Director C',
            job: 'Director',
            profilePath: null,
            department: 'Directing',
          },
        ],
      } as CreditsResponseDto;

      const result = service.getDirectors(credits);

      expect(result).toHaveLength(2);
      expect(result.every((p) => p.job === 'Director')).toBe(true);
    });

    it.each([
      [
        'no directors in crew',
        {
          crew: [
            {
              id: 1,
              name: 'Producer',
              job: 'Producer',
              profilePath: null,
              department: 'Production',
            },
          ],
        },
      ],
      ['credits is null', null],
    ])('should return empty array when %s', (_label, input) => {
      expect(service.getDirectors(input as never)).toEqual([]);
    });
  });

  describe('getMovieRecommendations', () => {
    it('should fetch, cache and return mapped recommendations', async () => {
      const raw = { results: [], page: 1, total_pages: 1, total_results: 0 };
      const mapped = { results: [], page: 1, totalPages: 1, totalResults: 0 };
      cacheManager.get.mockResolvedValue(undefined);
      axiosMock.onGet('/movie/603/recommendations').reply(200, raw);
      tmdbResponseMapperService.mapMoviesResponse.mockReturnValue(mapped);

      const result = await service.getMovieRecommendations(603);

      expect(result).toEqual(mapped);
      expect(axiosMock.history.get[0].params).toEqual({ language: 'en-US' });
      expect(cacheManager.set).toHaveBeenCalledWith(
        'movie-recommendations:603:en-US',
        mapped,
        undefined,
      );
    });

    it('should return cached data without hitting API', async () => {
      const cached = { results: [], page: 1, totalPages: 1, totalResults: 0 };
      cacheManager.get.mockResolvedValue(cached);

      const result = await service.getMovieRecommendations(603);

      expect(result).toBe(cached);
      expect(axiosMock.history.get).toHaveLength(0);
    });

    it('should throw NotFoundException on 404', async () => {
      cacheManager.get.mockResolvedValue(undefined);
      axiosMock
        .onGet('/movie/1/recommendations')
        .reply(404, { status_message: 'Not found' });

      await expect(service.getMovieRecommendations(1)).rejects.toThrow(
        NotFoundException,
      );
    });

    it('should throw InternalServerErrorException on other errors', async () => {
      cacheManager.get.mockResolvedValue(undefined);
      axiosMock.onGet('/movie/1/recommendations').reply(500);

      await expect(service.getMovieRecommendations(1)).rejects.toThrow(
        InternalServerErrorException,
      );
    });
  });

  describe('getTVShowRecommendations', () => {
    it('should fetch and map TV recommendations', async () => {
      const raw = { results: [], page: 1, total_pages: 1, total_results: 0 };
      cacheManager.get.mockResolvedValue(undefined);
      axiosMock.onGet('/tv/1399/recommendations').reply(200, raw);
      tmdbResponseMapperService.mapTvShows.mockReturnValue('mapped' as never);

      expect(await service.getTVShowRecommendations(1399)).toBe('mapped');
      expect(tmdbResponseMapperService.mapTvShows).toHaveBeenCalledWith(raw);
    });
  });

  describe('search endpoints', () => {
    const raw = {
      results: [{ id: 1, name: 'autumn' }],
      page: 1,
      total_pages: 1,
      total_results: 1,
    };

    it('should search people with query and language', async () => {
      axiosMock.onGet('/search/person').reply(200, raw);
      tmdbResponseMapperService.mapPersonSearch.mockReturnValue(
        'people' as never,
      );

      expect(await service.searchPeople('Tim Burton')).toBe('people');
      expect(axiosMock.history.get[0].params).toEqual({
        query: 'Tim Burton',
        language: 'en-US',
      });
    });

    it('should search companies', async () => {
      axiosMock.onGet('/search/company').reply(200, raw);
      tmdbResponseMapperService.mapCompanySearch.mockReturnValue(
        'companies' as never,
      );

      expect(await service.searchCompanies('A24')).toBe('companies');
      expect(axiosMock.history.get[0].params).toEqual({ query: 'A24' });
    });

    it('should search keywords and return id/name pairs', async () => {
      axiosMock.onGet('/search/keyword').reply(200, raw);

      expect(await service.searchKeywords('autumn')).toEqual({
        page: 1,
        results: [{ id: 1, name: 'autumn' }],
        totalPages: 1,
        totalResults: 1,
      });
    });
  });

  describe('getPersonCombinedCredits', () => {
    it('should fetch, cache and map combined credits', async () => {
      cacheManager.get.mockResolvedValue(undefined);
      axiosMock
        .onGet('/person/510/combined_credits')
        .reply(200, { cast: [], crew: [] });
      tmdbResponseMapperService.mapCombinedCredits.mockReturnValue(
        'credits' as never,
      );

      expect(await service.getPersonCombinedCredits(510)).toBe('credits');
      expect(cacheManager.set).toHaveBeenCalledWith(
        'person-credits:510:en-US',
        'credits',
        undefined,
      );
    });
  });

  describe('getCollection', () => {
    it('should fetch and map the collection', async () => {
      cacheManager.get.mockResolvedValue(undefined);
      axiosMock.onGet('/collection/86311').reply(200, { id: 86311, parts: [] });
      tmdbResponseMapperService.mapCollectionDetails.mockReturnValue(
        'collection' as never,
      );

      expect(await service.getCollection(86311)).toBe('collection');
    });
  });

  describe('getGenres', () => {
    it('should fetch and cache the genre list for the media type', async () => {
      cacheManager.get.mockResolvedValue(undefined);
      axiosMock
        .onGet('/genre/tv/list')
        .reply(200, { genres: [{ id: 18, name: 'Drama' }] });

      expect(await service.getGenres(MediaType.TV)).toEqual([
        { id: 18, name: 'Drama' },
      ]);
      expect(cacheManager.set).toHaveBeenCalledWith(
        'genres:tv:en-US',
        [{ id: 18, name: 'Drama' }],
        undefined,
      );
    });
  });

  describe('discover by filters', () => {
    const raw = { results: [], page: 1, total_pages: 1, total_results: 0 };

    beforeEach(() => {
      cacheManager.get.mockResolvedValue(undefined);
    });

    it('should build movie discover params with people and release dates', async () => {
      axiosMock.onGet('/discover/movie').reply(200, raw);
      tmdbResponseMapperService.mapMoviesResponse.mockReturnValue(
        'movies' as never,
      );

      const result = await service.discoverMoviesByFilters({
        genreIds: [18, 35],
        keywordIds: [1, 2],
        personIds: [510, 85],
        companyIds: [41077, 293354],
        originCountry: 'UA',
        originalLanguage: 'uk',
        releaseDateFrom: '2000-01-01',
        releaseDateTo: '2010-12-31',
        sortBy: DiscoverSortBy.RATING,
        minVoteCount: 200,
        page: 2,
      });

      expect(result).toBe('movies');
      expect(axiosMock.history.get[0].params).toEqual({
        language: 'en-US',
        include_adult: false,
        page: 2,
        sort_by: 'vote_average.desc',
        with_genres: '18,35',
        with_keywords: '1|2',
        with_people: '510,85',
        with_companies: '41077|293354',
        with_origin_country: 'UA',
        with_original_language: 'uk',
        'vote_count.gte': 200,
        'primary_release_date.gte': '2000-01-01',
        'primary_release_date.lte': '2010-12-31',
      });
      expect(cacheManager.set).toHaveBeenCalledWith(
        expect.stringContaining('discover:movie:filters'),
        'movies',
        DISCOVER_CACHE_TTL_MS,
      );
    });

    it('should build TV discover params without people and with air dates', async () => {
      axiosMock.onGet('/discover/tv').reply(200, raw);
      tmdbResponseMapperService.mapTvShows.mockReturnValue('tv' as never);

      await service.discoverTVShowsByFilters({
        personIds: [510],
        keywordIds: [1, 2],
        keywordMode: KeywordMatchMode.ALL,
        releaseDateTo: '2020-12-31',
      });

      expect(axiosMock.history.get[0].params).toEqual({
        language: 'en-US',
        include_adult: false,
        sort_by: 'popularity.desc',
        with_keywords: '1,2',
        'first_air_date.lte': '2020-12-31',
      });
    });
  });
});
