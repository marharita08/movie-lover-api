import type { ThemeCandidate } from '../tools/theme-candidates.service';

/** Formats theme candidates as a list with their TMDB ids and the user's titles they are similar to. */
export const formatThemeCandidates = (candidates: ThemeCandidate[]): string =>
  candidates
    .map(
      ({ title, type, tmdbId, releaseDate, rating, genres, similarTo }) =>
        `- ${title} (${type}, tmdb ${tmdbId}, ${releaseDate.slice(0, 4)}, rating ${rating.toFixed(1)}; ${genres.join(', ')}) - similar to ${similarTo.join(', ')}`,
    )
    .join('\n');
