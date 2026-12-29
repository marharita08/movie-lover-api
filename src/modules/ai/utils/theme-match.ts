import { LibraryTheme } from '../../list/dto';

interface ThemedDetails {
  genres: string[];
  keywords: string[];
  countries: string[];
}

const TMDB_GENRE_NAMES: Record<string, string> = {
  'sci-fi': 'science fiction',
};

const includesWords = (value: string, words: string): boolean =>
  ` ${value.toLowerCase()} `.includes(` ${words.toLowerCase()} `);

const hasGenre = (genres: string[], genre: string): boolean => {
  const name = genre.toLowerCase();
  return genres.some(
    (value) =>
      includesWords(value, name) ||
      includesWords(value, TMDB_GENRE_NAMES[name] ?? name),
  );
};

/** Returns whether TMDB details match any theme keyword, every theme genre and the theme country. */
export const matchesTheme = (
  { genres, keywords, countries }: ThemedDetails,
  theme: LibraryTheme,
): boolean =>
  (theme.keywords.length === 0 ||
    theme.keywords.some((words) =>
      keywords.some((keyword) => includesWords(keyword, words)),
    )) &&
  theme.genres.every((genre) => hasGenre(genres, genre)) &&
  (!theme.country || countries.includes(theme.country));
