import { MediaType } from 'src/entities';

import { ThemeTitle } from '../../list/dto';

import { formatThemeDigest } from './theme-digest';

const THEME = { keywords: ['christmas'], genres: [], country: null };

const title = (overrides: Partial<ThemeTitle> = {}): ThemeTitle => ({
  tmdbId: 508965,
  title: 'Klaus',
  type: MediaType.MOVIE,
  year: 2019,
  genres: ['Comedy'],
  keywords: ['christmas'],
  userRating: null,
  ...overrides,
});

describe('formatThemeDigest', () => {
  it('should count genres over rated and unrated titles', () => {
    const digest = formatThemeDigest(THEME, [
      title({ genres: ['Family'] }),
      title({ title: 'Last Christmas', genres: ['Comedy', 'Romance'] }),
      title({ title: 'Four Christmases', genres: ['Comedy'], userRating: 6 }),
    ]);

    expect(digest).toContain(
      "Theme: christmas. 3 titles in the user's lists, 1 rated.",
    );
    expect(digest).toContain('Genres (titles): Comedy 2; Family 1; Romance 1');
    expect(digest).toContain(
      'Highest rated: Four Christmases (2019, movie, rated 6)',
    );
    expect(digest).toContain(
      'Titles without a rating: Klaus (2019, movie); Last Christmas (2019, movie)',
    );
  });

  it('should list rated titles from the highest rating', () => {
    const digest = formatThemeDigest(THEME, [
      title({ title: 'Low', userRating: 5 }),
      title({ title: 'High', userRating: 9 }),
    ]);

    expect(digest.indexOf('High')).toBeLessThan(digest.indexOf('Low'));
    expect(digest).not.toContain('Titles without a rating');
  });

  it('should keep only repeated, non-technical keywords', () => {
    const keywords = ['christmas', 'aftercreditsstinger'];
    const digest = formatThemeDigest(THEME, [
      title({ keywords: [...keywords, 'elf'] }),
      title({ keywords }),
    ]);

    expect(digest).toContain('Keywords (titles): christmas 2\n');
  });

  it('should return an empty string without titles', () => {
    expect(formatThemeDigest(THEME, [])).toBe('');
  });
});
