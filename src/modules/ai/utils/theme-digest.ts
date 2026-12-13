import { LibraryTheme, ThemeTitle } from '../../list/dto';
import {
  TASTE_DIGEST_IGNORED_KEYWORDS,
  THEME_DIGEST_LIMITS,
  THEME_KEYWORD_MIN_TITLES,
} from '../const/const';

const formatTitle = ({ title, year, type, userRating }: ThemeTitle): string =>
  `${title} (${[year, type, userRating && `rated ${userRating}`]
    .filter(Boolean)
    .join(', ')})`;

/** Counts how many titles contain each value, most frequent first. */
const countValues = (valuesPerTitle: string[][]): [string, number][] => {
  const counts = new Map<string, number>();
  valuesPerTitle.forEach((values) =>
    new Set(values).forEach((value) =>
      counts.set(value, (counts.get(value) ?? 0) + 1),
    ),
  );
  return [...counts.entries()].sort((a, b) => b[1] - a[1]);
};

const formatCounts = (counts: [string, number][], limit: number): string[] =>
  counts.slice(0, limit).map(([name, count]) => `${name} ${count}`);

/** Formats the user's titles on a theme with their genre and keyword counts, or '' when there are none. */
export const formatThemeDigest = (
  theme: LibraryTheme,
  titles: ThemeTitle[],
): string => {
  if (titles.length === 0) {
    return '';
  }

  const label = [...theme.keywords, ...theme.genres, theme.country]
    .filter(Boolean)
    .join(', ');
  const rated = titles
    .filter((title) => title.userRating !== null)
    .sort((a, b) => b.userRating! - a.userRating!);
  const unrated = titles.filter((title) => title.userRating === null);
  const keywords = countValues(titles.map((title) => title.keywords)).filter(
    ([name, count]) =>
      count >= THEME_KEYWORD_MIN_TITLES &&
      !TASTE_DIGEST_IGNORED_KEYWORDS.has(name.toLowerCase()),
  );

  const sections: [string, string[]][] = [
    [
      'Genres (titles)',
      formatCounts(
        countValues(titles.map((title) => title.genres)),
        THEME_DIGEST_LIMITS.genres,
      ),
    ],
    ['Keywords (titles)', formatCounts(keywords, THEME_DIGEST_LIMITS.keywords)],
    [
      'Highest rated',
      rated.slice(0, THEME_DIGEST_LIMITS.rated).map(formatTitle),
    ],
    [
      'Titles without a rating',
      unrated.slice(0, THEME_DIGEST_LIMITS.unrated).map(formatTitle),
    ],
  ];

  return [
    `Theme: ${label}. ${titles.length} titles in the user's lists, ${rated.length} rated.`,
    ...sections
      .filter(([, items]) => items.length > 0)
      .map(([name, items]) => `${name}: ${items.join('; ')}`),
  ].join('\n');
};
