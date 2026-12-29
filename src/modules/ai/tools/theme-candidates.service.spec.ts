import { MediaType } from 'src/entities';

import { ThemeTitle } from '../../list/dto';
import { TmdbService } from '../../tmdb/tmdb.service';

import { KnownTitlesFilter } from './known-titles-filter';
import { ThemeCandidatesService } from './theme-candidates.service';

const THEME = { keywords: ['christmas'], genres: [], country: null };

const anchor = (tmdbId: number, userRating: number | null): ThemeTitle => ({
  tmdbId,
  title: `Favorite ${tmdbId}`,
  type: MediaType.MOVIE,
  year: 2020,
  genres: [],
  keywords: ['christmas'],
  userRating,
});

describe('ThemeCandidatesService', () => {
  let tmdb: { getMovieRecommendations: jest.Mock; movieDetails: jest.Mock };
  let keywords: Record<number, string[]>;
  let releaseDates: Record<number, string>;

  const find = (titles: ThemeTitle[], theme: typeof THEME = THEME) =>
    new ThemeCandidatesService(tmdb as unknown as TmdbService).findCandidates(
      theme,
      titles,
      new KnownTitlesFilter(
        { includeLibraryTitles: false, previouslyRecommended: new Set() },
        () => Promise.resolve(new Set(['movie:99'])),
      ),
    );

  const recommend = (byAnchor: Record<number, number[]>) =>
    tmdb.getMovieRecommendations.mockImplementation((id: number) =>
      Promise.resolve({
        results: byAnchor[id].map((item) => ({ id: item, title: `T${item}` })),
      }),
    );

  beforeEach(() => {
    keywords = {};
    releaseDates = {};
    tmdb = {
      getMovieRecommendations: jest.fn(),
      movieDetails: jest.fn((id: number) =>
        Promise.resolve({
          id,
          title: `T${id}`,
          releaseDate: releaseDates[id] ?? '2010-01-01',
          genres: [],
          keywords: (keywords[id] ?? ['christmas']).map((name) => ({ name })),
          productionCountries: [],
          productionCompanies: [],
          voteAverage: 7,
        }),
      ),
    };
  });

  it('should put titles similar to several favorites first', async () => {
    recommend({ 1: [10, 11], 2: [12, 11] });

    const result = await find([anchor(1, 9), anchor(2, 8)]);

    expect(result.map((item) => item.tmdbId)).toEqual([11, 10, 12]);
    expect(result[0].similarTo).toEqual([
      'Favorite 1 (rated 9)',
      'Favorite 2 (rated 8)',
    ]);
  });

  it('should drop known, off-theme and unreleased titles', async () => {
    recommend({ 1: [99, 10, 11, 12] });
    keywords[10] = ['world war ii'];
    releaseDates[11] = '2999-01-01';

    const result = await find([anchor(1, 9)]);

    expect(result.map((item) => item.tmdbId)).toEqual([12]);
  });

  it('should use only highly rated titles as favorites', async () => {
    recommend({ 1: [10] });

    await find([anchor(1, 7), anchor(2, 6), anchor(3, null)]);

    expect(tmdb.getMovieRecommendations.mock.calls).toEqual([[1]]);
  });

  it('should skip failed requests', async () => {
    tmdb.getMovieRecommendations
      .mockRejectedValueOnce(new Error('down'))
      .mockResolvedValueOnce({ results: [{ id: 10, title: 'T10' }] });

    const result = await find([anchor(1, 9), anchor(2, 8)]);

    expect(result.map((item) => item.tmdbId)).toEqual([10]);
  });

  it('should return nothing for a theme with only a country', async () => {
    const theme = { keywords: [], genres: [], country: 'UA' };

    const result = await find([anchor(1, 9)], theme as unknown as typeof THEME);

    expect(result).toEqual([]);
    expect(tmdb.getMovieRecommendations).not.toHaveBeenCalled();
  });
});
