import { NotFoundException } from '@nestjs/common';

import { MediaType } from 'src/entities';

import { DiscoverSortBy } from '../../tmdb/dto';
import { TmdbService } from '../../tmdb/tmdb.service';
import { TOOL_RATING_SORT_MIN_VOTES } from '../const/const';

import { SeenMediaTracker } from './seen-media-tracker';
import { TmdbAgentToolsService } from './tmdb-agent-tools.service';

const movie = (id: number, overrides = {}) => ({
  id,
  title: `Movie ${id}`,
  originalTitle: `Movie ${id}`,
  releaseDate: '2010-01-01',
  voteAverage: 7.5,
  voteCount: 1000,
  overview: 'Overview',
  ...overrides,
});

const tvShow = (id: number) => ({
  id,
  name: `Show ${id}`,
  originalName: `Original ${id}`,
  firstAirDate: '2015-05-05',
  voteAverage: 8,
  voteCount: 500,
  overview: 'TV overview',
});

const page = <T>(results: T[]) => ({
  page: 1,
  results,
  totalPages: 1,
  totalResults: results.length,
});

describe('TmdbAgentToolsService', () => {
  let tmdbService: Record<string, jest.Mock>;
  let tracker: SeenMediaTracker;
  let tools: ReturnType<TmdbAgentToolsService['createTools']>;

  const run = async (name: string, input: object): Promise<any> =>
    JSON.parse(
      (await tools
        .find((t) => t.name === name)!
        .invoke(input as never)) as string,
    );

  beforeEach(() => {
    tmdbService = {
      searchMovies: jest.fn(),
      searchTVShows: jest.fn(),
      getMovieRecommendations: jest.fn(),
      getTVShowRecommendations: jest.fn(),
      movieDetails: jest.fn(),
      getTVShowDetails: jest.fn(),
      searchPeople: jest.fn(),
      getPersonCombinedCredits: jest.fn(),
      searchKeywords: jest.fn(),
      searchCompanies: jest.fn(),
      discoverMoviesByFilters: jest.fn(),
      discoverTVShowsByFilters: jest.fn(),
      getGenres: jest.fn(),
      getCollection: jest.fn(),
    };
    tracker = new SeenMediaTracker();
    tools = new TmdbAgentToolsService(
      tmdbService as unknown as TmdbService,
    ).createTools(tracker);
  });

  it('should expose all TMDB tools', () => {
    expect(tools.map((t) => t.name)).toEqual([
      'search_title',
      'get_similar',
      'get_details',
      'search_person',
      'person_credits',
      'search_keyword',
      'search_company',
      'discover',
      'get_collection',
    ]);
  });

  describe('search_title', () => {
    it('should search both types by default, summarize and track results', async () => {
      tmdbService.searchMovies.mockResolvedValue(page([movie(1)]));
      tmdbService.searchTVShows.mockResolvedValue(page([tvShow(2)]));

      const result = await run('search_title', { query: 'Dune' });

      expect(tmdbService.searchMovies).toHaveBeenCalledWith({
        query: 'Dune',
        year: undefined,
      });
      expect(result).toEqual([
        {
          tmdbId: 1,
          type: MediaType.MOVIE,
          title: 'Movie 1',
          releaseDate: '2010-01-01',
          rating: 7.5,
          votes: 1000,
          overview: 'Overview',
        },
        {
          tmdbId: 2,
          type: MediaType.TV,
          title: 'Show 2',
          originalTitle: 'Original 2',
          releaseDate: '2015-05-05',
          rating: 8,
          votes: 500,
          overview: 'TV overview',
        },
      ]);
      expect(tracker.has(MediaType.MOVIE, 1)).toBe(true);
      expect(tracker.has(MediaType.TV, 2)).toBe(true);
    });

    it('should search only the requested type', async () => {
      tmdbService.searchTVShows.mockResolvedValue(page([]));

      await run('search_title', { query: 'Dark', type: MediaType.TV });

      expect(tmdbService.searchMovies).not.toHaveBeenCalled();
    });
  });

  it('get_similar should use TV recommendations for TV titles', async () => {
    tmdbService.getTVShowRecommendations.mockResolvedValue(page([tvShow(3)]));

    const result = await run('get_similar', {
      type: MediaType.TV,
      tmdbId: 1399,
    });

    expect(tmdbService.getTVShowRecommendations).toHaveBeenCalledWith(1399);
    expect(result[0].tmdbId).toBe(3);
    expect(tracker.has(MediaType.TV, 3)).toBe(true);
  });

  it('get_details should describe a movie with keywords and collection', async () => {
    tmdbService.movieDetails.mockResolvedValue({
      ...movie(10),
      status: 'Released',
      runtime: 120,
      genres: [{ id: 1, name: 'Drama' }],
      keywords: [{ id: 5, name: 'autumn' }],
      belongsToCollection: { id: 99, name: 'Saga' },
      originalLanguage: 'en',
      productionCountries: [{ iso31661: 'US', name: 'USA' }],
      productionCompanies: [{ id: 3, name: 'A24' }],
      tagline: null,
    });

    const result = await run('get_details', {
      type: MediaType.MOVIE,
      tmdbId: 10,
    });

    expect(result).toMatchObject({
      tmdbId: 10,
      genres: ['Drama'],
      keywords: ['autumn'],
      collection: { id: 99, name: 'Saga' },
      companies: [{ id: 3, name: 'A24' }],
    });
    expect(tracker.has(MediaType.MOVIE, 10)).toBe(true);
  });

  it('get_details should return a not-found error object', async () => {
    tmdbService.getTVShowDetails.mockRejectedValue(new NotFoundException());

    const result = await run('get_details', { type: MediaType.TV, tmdbId: 1 });

    expect(result).toEqual({ error: 'Not found' });
  });

  it('person_credits should merge roles, sort by votes and track titles', async () => {
    tmdbService.getPersonCombinedCredits.mockResolvedValue({
      cast: [
        {
          id: 1,
          type: MediaType.MOVIE,
          title: 'Cameo',
          releaseDate: null,
          role: 'Himself',
          voteAverage: 6,
          voteCount: 10,
        },
      ],
      crew: [
        {
          id: 2,
          type: MediaType.MOVIE,
          title: 'Big Fish',
          releaseDate: '2003-12-25',
          role: 'Director',
          voteAverage: 7.7,
          voteCount: 5000,
        },
        {
          id: 2,
          type: MediaType.MOVIE,
          title: 'Big Fish',
          releaseDate: '2003-12-25',
          role: 'Producer',
          voteAverage: 7.7,
          voteCount: 5000,
        },
      ],
    });

    const result = await run('person_credits', { personId: 510, role: 'crew' });

    expect(result).toEqual([
      {
        tmdbId: 2,
        type: MediaType.MOVIE,
        title: 'Big Fish',
        releaseDate: '2003-12-25',
        roles: ['Director', 'Producer'],
        voteAverage: 7.7,
        voteCount: 5000,
      },
    ]);
    expect(tracker.has(MediaType.MOVIE, 2)).toBe(true);
    expect(tracker.has(MediaType.MOVIE, 1)).toBe(false);
  });

  describe('discover', () => {
    beforeEach(() => {
      tmdbService.getGenres.mockResolvedValue([
        { id: 18, name: 'Drama' },
        { id: 35, name: 'Comedy' },
      ]);
      tmdbService.discoverMoviesByFilters.mockResolvedValue(page([movie(4)]));
      tmdbService.discoverTVShowsByFilters.mockResolvedValue(page([tvShow(5)]));
    });

    it('should map genre names to ids, years to dates and cap at today', async () => {
      const today = new Date().toISOString().split('T')[0];

      const result = await run('discover', {
        type: MediaType.MOVIE,
        genres: ['drama'],
        personIds: [510],
        originCountry: 'ua',
        originalLanguage: 'UK',
        yearFrom: 2000,
        yearTo: 2099,
      });

      expect(tmdbService.getGenres).toHaveBeenCalledWith(MediaType.MOVIE);
      expect(tmdbService.discoverMoviesByFilters).toHaveBeenCalledWith(
        expect.objectContaining({
          genreIds: [18],
          personIds: [510],
          originCountry: 'UA',
          originalLanguage: 'uk',
          releaseDateFrom: '2000-01-01',
          releaseDateTo: today,
        }),
      );
      expect(result[0].tmdbId).toBe(4);
      expect(tracker.has(MediaType.MOVIE, 4)).toBe(true);
    });

    it('should keep future dates when unreleased titles are requested', async () => {
      await run('discover', {
        type: MediaType.TV,
        yearTo: 2099,
        includeUnreleased: true,
      });

      expect(tmdbService.discoverTVShowsByFilters).toHaveBeenCalledWith(
        expect.objectContaining({ releaseDateTo: '2099-12-31' }),
      );
    });

    it('should default the minimum vote count when sorting by rating', async () => {
      await run('discover', {
        type: MediaType.MOVIE,
        sortBy: DiscoverSortBy.RATING,
      });

      expect(tmdbService.discoverMoviesByFilters).toHaveBeenCalledWith(
        expect.objectContaining({ minVoteCount: TOOL_RATING_SORT_MIN_VOTES }),
      );
    });

    it('should return an error listing available genres for unknown names', async () => {
      const result = await run('discover', {
        type: MediaType.MOVIE,
        genres: ['Space opera'],
      });

      expect(result.error).toContain('Unknown movie genres: Space opera');
      expect(result.error).toContain('Drama, Comedy');
      expect(tmdbService.discoverMoviesByFilters).not.toHaveBeenCalled();
    });

    it('should reject person filters for TV', async () => {
      const result = await run('discover', {
        type: MediaType.TV,
        personIds: [1],
      });

      expect(result.error).toContain('movies only');
      expect(tmdbService.discoverTVShowsByFilters).not.toHaveBeenCalled();
    });
  });

  it('get_collection should return parts in release order and track them', async () => {
    tmdbService.getCollection.mockResolvedValue({
      id: 86311,
      name: 'The Avengers Collection',
      overview: 'MCU',
      parts: [
        movie(3, { releaseDate: '2019-04-24' }),
        movie(1, { releaseDate: '2012-04-25' }),
        movie(9, { releaseDate: null }),
      ],
    });

    const result = await run('get_collection', { collectionId: 86311 });

    expect(result.parts.map((part: { tmdbId: number }) => part.tmdbId)).toEqual(
      [1, 3, 9],
    );
    expect(tracker.has(MediaType.MOVIE, 9)).toBe(true);
  });

  it('search_person should return the first results without tracking media', async () => {
    tmdbService.searchPeople.mockResolvedValue(
      page([{ id: 510, name: 'Tim Burton', knownForDepartment: 'Directing' }]),
    );

    const result = await run('search_person', { query: 'Tim Burton' });

    expect(result).toEqual([
      { id: 510, name: 'Tim Burton', knownForDepartment: 'Directing' },
    ]);
  });
});
