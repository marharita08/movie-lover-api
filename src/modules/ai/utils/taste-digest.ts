import { DimensionStat, RatedTitle, TasteData } from '../../list/dto';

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
  stat.averageRating === null
    ? `${stat.name} (${stat.count})`
    : `${stat.name} (${stat.count}, avg ${stat.averageRating})`;

/** Formats the user's favorite titles and top genres, keywords and directors as labeled lines, or '' when there is no data. */
export const formatTasteDigest = (data: TasteData): string => {
  const sections: [string, string[]][] = [
    ['Favorite titles', data.favoriteTitles.map(formatTitle)],
    ['Top genres (titles, avg user rating)', data.genres.map(formatStat)],
    ['Top keywords (titles, avg user rating)', data.keywords.map(formatStat)],
    ['Top directors (titles, avg user rating)', data.directors.map(formatStat)],
  ];

  return sections
    .filter(([, items]) => items.length > 0)
    .map(([label, items]) => `${label}: ${items.join('; ')}`)
    .join('\n');
};
