import { MediaType } from 'src/entities';

import { LibraryToolsService } from './library-tools.service';
import { ListAnalyticsService } from './list-analytics.service';

describe('LibraryToolsService', () => {
  let qb: Record<string, jest.Mock>;
  let service: LibraryToolsService;

  const row = (tmdbId: number, totalCount: number) => ({
    tmdbId,
    title: `Title ${tmdbId}`,
    type: MediaType.MOVIE,
    year: 2020,
    genres: [],
    originalLanguage: 'en',
    collectionName: null,
    imdbRating: null,
    userRating: null,
    dateRated: null,
    lists: ['Watchlist'],
    totalCount: String(totalCount),
  });

  beforeEach(() => {
    qb = {};
    for (const method of [
      'select',
      'addSelect',
      'setParameters',
      'orderBy',
      'addOrderBy',
      'limit',
      'offset',
      'andWhere',
    ]) {
      qb[method] = jest.fn(() => qb);
    }
    qb.getRawMany = jest.fn().mockResolvedValue([]);

    service = new LibraryToolsService({
      createLibraryQuery: jest.fn(() => qb),
    } as unknown as ListAnalyticsService);
  });

  describe('queryLibrary', () => {
    it('should match company and keyword as whole words', async () => {
      await service.queryLibrary('user-1', {
        company: 'Marvel',
        keyword: 'marvel cinematic universe (mcu)',
      });

      expect(qb.andWhere).toHaveBeenCalledWith(
        expect.stringContaining('value ~* :company'),
        { company: '\\mMarvel\\M' },
      );
      expect(qb.andWhere).toHaveBeenCalledWith(
        expect.stringContaining('value ~* :keyword'),
        { keyword: '\\mmarvel cinematic universe \\(mcu\\)' },
      );
    });

    it('should escape LIKE wildcards in the collection filter', async () => {
      await service.queryLibrary('user-1', { collection: '100%' });

      expect(qb.andWhere).toHaveBeenCalledWith(
        'media.collectionName ILIKE :collection',
        { collection: '%100\\%%' },
      );
    });

    it('should filter by production country', async () => {
      await service.queryLibrary('user-1', { country: 'UA' });

      expect(qb.andWhere).toHaveBeenCalledWith(
        expect.stringContaining('unnest(media.countries)'),
        { country: 'UA' },
      );
    });

    it('should return the next offset when more titles match', async () => {
      qb.getRawMany.mockResolvedValue([row(1, 3), row(2, 3)]);

      const result = await service.queryLibrary('user-1', { limit: 2 });

      expect(qb.offset).toHaveBeenCalledWith(0);
      expect(result.totalResults).toBe(3);
      expect(result.nextOffset).toBe(2);
    });

    it('should return a null next offset on the last page', async () => {
      qb.getRawMany.mockResolvedValue([row(3, 3)]);

      const result = await service.queryLibrary('user-1', {
        limit: 2,
        offset: 2,
      });

      expect(qb.offset).toHaveBeenCalledWith(2);
      expect(result.results.map((item) => item.tmdbId)).toEqual([3]);
      expect(result.nextOffset).toBeNull();
    });
  });

  describe('getThemeTitles', () => {
    it('should match any keyword, every genre and the country', async () => {
      await service.getThemeTitles('user-1', {
        keywords: ['christmas', 'santa claus'],
        genres: ['Comedy', 'Romance'],
        country: 'US',
      });

      expect(qb.andWhere.mock.calls.map((call: unknown[]) => call[1])).toEqual([
        { themeKeywords: ['\\mchristmas\\M', '\\msanta claus\\M'] },
        { themeGenre0: 'Comedy' },
        { themeGenre1: 'Romance' },
        { country: 'US' },
      ]);
    });

    it('should apply only the filters the theme has', async () => {
      await service.getThemeTitles('user-1', {
        keywords: [],
        genres: [],
        country: 'UA',
      });

      expect(qb.andWhere).toHaveBeenCalledTimes(1);
    });
  });
});
