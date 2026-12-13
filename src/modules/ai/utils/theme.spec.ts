import { normalizeTheme } from './theme';

describe('normalizeTheme', () => {
  it('should trim values and uppercase the country code', () => {
    expect(
      normalizeTheme({
        keywords: [' christmas ', ''],
        genres: ['Comedy'],
        country: 'ua',
      }),
    ).toEqual({ keywords: ['christmas'], genres: ['Comedy'], country: 'UA' });
  });

  it('should drop an invalid country code', () => {
    expect(
      normalizeTheme({ keywords: ['mcu'], genres: [], country: 'Ukraine' }),
    ).toEqual({ keywords: ['mcu'], genres: [], country: null });
  });

  it('should return null for an empty theme', () => {
    expect(
      normalizeTheme({ keywords: [' '], genres: [], country: '' }),
    ).toBeNull();
  });
});
