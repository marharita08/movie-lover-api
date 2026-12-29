import { MediaType } from 'src/entities';

import { TmdbService } from '../../tmdb/tmdb.service';
import {
  TOOL_POPULARITY_SORT_MIN_VOTES_LOCAL,
  TOOL_RATING_SORT_MIN_VOTES,
  TOOL_RATING_SORT_MIN_VOTES_LOCAL,
  TOOL_RATING_SORT_MIN_VOTES_LOCAL_TV,
} from '../const/const';

import { KnownTitlesFilter } from './known-titles-filter';
import { SeenMediaTracker } from './seen-media-tracker';
import { TmdbAgentToolsService } from './tmdb-agent-tools.service';

describe('TmdbAgentToolsService', () => {
  let tmdbService: {
    discoverMoviesByFilters: jest.Mock;
    discoverTVShowsByFilters: jest.Mock;
  };
  let tools: ReturnType<TmdbAgentToolsService['createTools']>;

  const discover = async (args: Record<string, unknown>) => {
    const target = tools.find(
      (tool) => tool.name === 'discover',
    )! as unknown as {
      invoke: (input: Record<string, unknown>) => Promise<string>;
    };
    const input = { type: 'movie', ...args };
    await target.invoke(input);
    const mock =
      input.type === 'tv'
        ? tmdbService.discoverTVShowsByFilters
        : tmdbService.discoverMoviesByFilters;
    return mock.mock.calls[0][0] as {
      minVoteCount?: number;
    };
  };

  beforeEach(() => {
    tmdbService = {
      discoverMoviesByFilters: jest.fn().mockResolvedValue({ results: [] }),
      discoverTVShowsByFilters: jest.fn().mockResolvedValue({ results: [] }),
    };
    tools = new TmdbAgentToolsService(
      tmdbService as unknown as TmdbService,
    ).createTools(new SeenMediaTracker());
  });

  describe('discover', () => {
    it('should use the default vote minimum for rating sort', async () => {
      const filters = await discover({ sortBy: 'rating' });

      expect(filters.minVoteCount).toBe(TOOL_RATING_SORT_MIN_VOTES);
    });

    it.each([{ originCountry: 'UA' }, { originalLanguage: 'uk' }])(
      'should use the lower movie vote minimum for rating sort with %o',
      async (filter) => {
        const filters = await discover({ sortBy: 'rating', ...filter });

        expect(filters.minVoteCount).toBe(TOOL_RATING_SORT_MIN_VOTES_LOCAL);
      },
    );

    it.each([{ originCountry: 'UA' }, { originalLanguage: 'uk' }])(
      'should use the TV vote minimum for rating sort with %o',
      async (filter) => {
        const filters = await discover({
          type: 'tv',
          sortBy: 'rating',
          ...filter,
        });

        expect(filters.minVoteCount).toBe(TOOL_RATING_SORT_MIN_VOTES_LOCAL_TV);
      },
    );

    it('should use the default vote minimum for TV without local filters', async () => {
      const filters = await discover({ type: 'tv', sortBy: 'rating' });

      expect(filters.minVoteCount).toBe(TOOL_RATING_SORT_MIN_VOTES);
    });

    it('should keep an explicit vote minimum', async () => {
      const filters = await discover({
        sortBy: 'rating',
        originCountry: 'UA',
        minVoteCount: 5,
      });

      expect(filters.minVoteCount).toBe(5);
    });

    it.each([{ sortBy: 'popularity' }, {}])(
      'should use the popularity vote minimum with a country and %o',
      async (sort) => {
        const filters = await discover({ ...sort, originCountry: 'UA' });

        expect(filters.minVoteCount).toBe(TOOL_POPULARITY_SORT_MIN_VOTES_LOCAL);
      },
    );

    it.each([
      { sortBy: 'popularity' },
      { sortBy: 'release_date', originCountry: 'UA' },
      { originCountry: 'UA', includeUnreleased: true },
    ])('should not set a vote minimum for %o', async (args) => {
      const filters = await discover(args);

      expect(filters.minVoteCount).toBeUndefined();
    });
  });

  describe('known titles', () => {
    const LIBRARY_KEYS = new Set(['movie:1', 'movie:2']);
    let tracker: SeenMediaTracker;
    let tmdb: Record<string, jest.Mock>;

    const movies = (from: number, count: number, totalPages = 1) => ({
      results: Array.from({ length: count }, (_, index) => ({
        id: from + index,
        title: `Movie ${from + index}`,
      })),
      totalPages,
    });

    const run = async (
      name: string,
      args: Record<string, unknown>,
      includeLibraryTitles = false,
    ) => {
      tracker = new SeenMediaTracker();
      const target = new TmdbAgentToolsService(tmdb as unknown as TmdbService)
        .createTools(
          tracker,
          new KnownTitlesFilter(
            {
              includeLibraryTitles,
              previouslyRecommended: new Set(['movie:3']),
            },
            () => Promise.resolve(LIBRARY_KEYS),
          ),
        )
        .find((tool) => tool.name === name)! as unknown as {
        invoke: (input: Record<string, unknown>) => Promise<string>;
      };
      return JSON.parse(await target.invoke(args)) as unknown;
    };

    const ids = (items: { tmdbId: number }[]) =>
      items.map((item) => item.tmdbId);

    beforeEach(() => {
      tmdb = {
        discoverMoviesByFilters: jest.fn(),
        getMovieRecommendations: jest.fn().mockResolvedValue(movies(1, 5)),
        searchMovies: jest.fn().mockResolvedValue(movies(1, 4)),
      };
    });

    it('should hide library and recommended titles from discover', async () => {
      tmdb.discoverMoviesByFilters.mockResolvedValue(movies(1, 5));

      const result = (await run('discover', { type: 'movie' })) as {
        results: { tmdbId: number }[];
      };

      expect(ids(result.results)).toEqual([4, 5]);
      expect(result).toMatchObject({ hiddenCount: 3, nextPage: null });
      expect(tracker.has(MediaType.MOVIE, 1)).toBe(false);
      expect(tracker.has(MediaType.MOVIE, 4)).toBe(true);
    });

    it('should read more discover pages until there are enough new titles', async () => {
      tmdb.discoverMoviesByFilters
        .mockResolvedValueOnce(movies(1, 10, 5))
        .mockResolvedValueOnce(movies(10, 10, 5));

      const result = (await run('discover', { type: 'movie' })) as {
        results: { tmdbId: number }[];
      };

      expect(tmdb.discoverMoviesByFilters).toHaveBeenCalledTimes(2);
      expect(result.results).toHaveLength(16);
      expect(result).toMatchObject({ nextPage: 3 });
    });

    it('should stop after the page limit of one call', async () => {
      tmdb.discoverMoviesByFilters.mockResolvedValue(movies(1, 3, 9));

      const result = await run('discover', { type: 'movie' });

      expect(tmdb.discoverMoviesByFilters).toHaveBeenCalledTimes(3);
      expect(result).toMatchObject({ results: [], nextPage: 4 });
    });

    it('should mark library titles instead of hiding them when they are allowed', async () => {
      tmdb.discoverMoviesByFilters.mockResolvedValue(movies(1, 4));

      const result = (await run('discover', { type: 'movie' }, true)) as {
        results: { tmdbId: number; inLibrary?: boolean }[];
      };

      expect(ids(result.results)).toEqual([1, 2, 4]);
      expect(result.results.map((item) => !!item.inLibrary)).toEqual([
        true,
        true,
        false,
      ]);
    });

    it('should hide known titles from get_similar', async () => {
      const result = await run('get_similar', { type: 'movie', tmdbId: 9 });

      expect(ids(result as { tmdbId: number }[])).toEqual([4, 5]);
    });

    it('should keep and mark library titles in search_title', async () => {
      const result = (await run('search_title', {
        query: 'Movie',
        type: 'movie',
      })) as { tmdbId: number; inLibrary?: boolean }[];

      expect(ids(result)).toEqual([1, 2, 3, 4]);
      expect(result[0].inLibrary).toBe(true);
      expect(result[3].inLibrary).toBeUndefined();
    });
  });
});
