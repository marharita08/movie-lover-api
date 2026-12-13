import { DimensionStat, RatedTitle, TasteData } from '../../list/dto';
import {
  TASTE_DIGEST_IGNORED_KEYWORDS,
  TASTE_DIGEST_SECTIONS,
} from '../const/const';

interface SectionRule {
  limit: number;
  minRated: number;
}

const formatTitle = (title: RatedTitle): string => {
  const details = [
    title.year,
    title.type,
    `rated ${title.userRating}`,
    title.tmdbId && `tmdb ${title.tmdbId}`,
  ]
    .filter(Boolean)
    .join(', ');
  return `${title.title} (${details})`;
};

const formatStat = (stat: DimensionStat): string =>
  `${stat.name} (${stat.count}, avg ${stat.averageRating})`;

/** Keeps stats with enough ratings and an average at or above `averageRating`, most frequent first, up to the limit. */
const selectLiked = (
  stats: DimensionStat[],
  averageRating: number,
  { limit, minRated }: SectionRule,
): DimensionStat[] =>
  stats
    .filter(
      (stat) =>
        stat.ratedCount >= minRated &&
        stat.averageRating !== null &&
        stat.averageRating >= averageRating,
    )
    .sort((a, b) => b.count - a.count)
    .slice(0, limit);

/** Formats the user's average rating, favorite titles and liked genres, keywords and directors as labeled lines, or '' when there is no data. */
export const formatTasteDigest = (data: TasteData): string => {
  const { averageRating } = data;
  const liked = (stats: DimensionStat[], rule: SectionRule) =>
    averageRating === null ? [] : selectLiked(stats, averageRating, rule);
  const keywords = data.keywords.filter(
    (stat) => !TASTE_DIGEST_IGNORED_KEYWORDS.has(stat.name.toLowerCase()),
  );

  const sections: [string, string[]][] = [
    ['Favorite titles', data.favoriteTitles.map(formatTitle)],
    [
      'Liked genres (titles, avg user rating)',
      liked(data.genres, TASTE_DIGEST_SECTIONS.genres).map(formatStat),
    ],
    [
      'Liked keywords (titles, avg user rating)',
      liked(keywords, TASTE_DIGEST_SECTIONS.keywords).map(formatStat),
    ],
    [
      'Liked directors (titles, avg user rating)',
      liked(data.directors, TASTE_DIGEST_SECTIONS.directors).map(formatStat),
    ],
  ];
  const lines = sections
    .filter(([, items]) => items.length > 0)
    .map(([label, items]) => `${label}: ${items.join('; ')}`);

  if (lines.length === 0) {
    return '';
  }

  return averageRating === null
    ? lines.join('\n')
    : [
        `User's average rating: ${averageRating}. Liked means rated at or above this average.`,
        ...lines,
      ].join('\n');
};
