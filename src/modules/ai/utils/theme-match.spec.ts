import { matchesTheme } from './theme-match';

const details = {
  genres: ['Sci-Fi & Fantasy', 'Drama'],
  keywords: ['Dark Fantasy', 'witch'],
  countries: ['KR'],
};
const theme = { keywords: [], genres: [], country: null };

describe('matchesTheme', () => {
  it.each([
    { ...theme, keywords: ['christmas', 'dark fantasy'] },
    { ...theme, genres: ['Sci-Fi', 'Drama'] },
    { keywords: ['witch'], genres: ['Fantasy'], country: 'KR' },
  ])('should match %o', (value) => {
    expect(matchesTheme(details, value)).toBe(true);
  });

  it.each([
    { ...theme, keywords: ['wit'] },
    { ...theme, genres: ['Drama', 'Comedy'] },
    { ...theme, keywords: ['witch'], country: 'UA' },
  ])('should not match %o', (value) => {
    expect(matchesTheme(details, value)).toBe(false);
  });

  it('should match the TMDB name of the Sci-Fi genre', () => {
    expect(
      matchesTheme(
        { ...details, genres: ['Science Fiction'] },
        { ...theme, genres: ['Sci-Fi'] },
      ),
    ).toBe(true);
  });
});
