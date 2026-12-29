import { LibraryTheme } from '../../list/dto';
import { THEME_VALUES_LIMIT } from '../const/const';
import { RouterOutputDto } from '../dto/router-decision.dto';

const COUNTRY_CODE = /^[A-Z]{2}$/;

const cleanValues = (values: string[]): string[] =>
  values
    .map((value) => value.trim())
    .filter(Boolean)
    .slice(0, THEME_VALUES_LIMIT);

/** Trims the theme, drops blank values and invalid country codes, and returns null when nothing is left. */
export const normalizeTheme = (
  theme: RouterOutputDto['theme'],
): LibraryTheme | null => {
  const keywords = cleanValues(theme.keywords);
  const genres = cleanValues(theme.genres);
  const code = theme.country.trim().toUpperCase();
  const country = COUNTRY_CODE.test(code) ? code : null;

  return keywords.length > 0 || genres.length > 0 || country
    ? { keywords, genres, country }
    : null;
};
