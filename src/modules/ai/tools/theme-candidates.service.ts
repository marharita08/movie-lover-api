import { Injectable } from '@nestjs/common';

import { MediaType } from 'src/entities';
import { TraceCalls } from 'src/tracing/trace-calls.decorator';

import { LibraryTheme, ThemeTitle } from '../../list/dto';
import { TmdbService } from '../../tmdb/tmdb.service';
import {
  THEME_ANCHOR_MIN_RATING,
  THEME_ANCHORS_LIMIT,
  THEME_CANDIDATES_CHECK_LIMIT,
  THEME_CANDIDATES_LIMIT,
} from '../const/const';
import { toMediaKey } from '../utils/media-key';
import { matchesTheme } from '../utils/theme-match';

import { KnownTitlesFilter } from './known-titles-filter';
import {
  describeMovie,
  describeTvShow,
  MediaSummary,
  summarizeMovie,
  summarizeTvShow,
} from './media-summary';

interface SimilarTitle extends MediaSummary {
  rank: number;
  similarTo: string[];
}

export interface ThemeCandidate {
  tmdbId: number;
  type: MediaType;
  title: string;
  releaseDate: string;
  rating: number;
  genres: string[];
  similarTo: string[];
}

type ThemeAnchor = ThemeTitle & { tmdbId: number; userRating: number };

const isAnchor = (title: ThemeTitle): title is ThemeAnchor =>
  title.tmdbId !== null &&
  title.userRating !== null &&
  title.userRating >= THEME_ANCHOR_MIN_RATING;

const fulfilled = <T>(results: PromiseSettledResult<T>[]): T[] =>
  results
    .filter((result) => result.status === 'fulfilled')
    .map((result) => result.value);

@Injectable()
@TraceCalls()
export class ThemeCandidatesService {
  constructor(private readonly tmdbService: TmdbService) {}

  /** Returns new released titles on the theme that TMDB recommends for the user's highest rated titles on it. */
  async findCandidates(
    theme: LibraryTheme,
    titles: ThemeTitle[],
    knownTitles: KnownTitlesFilter,
  ): Promise<ThemeCandidate[]> {
    if (theme.keywords.length === 0 && theme.genres.length === 0) {
      return [];
    }

    const anchors = titles
      .filter(isAnchor)
      .sort((a, b) => b.userRating - a.userRating)
      .slice(0, THEME_ANCHORS_LIMIT);
    const similar = this.mergeSimilar(
      fulfilled(
        await Promise.allSettled(
          anchors.map((anchor) => this.getSimilar(anchor)),
        ),
      ).flat(),
    );
    const candidates = (await knownTitles.hide(similar)).slice(
      0,
      THEME_CANDIDATES_CHECK_LIMIT,
    );
    const today = new Date().toISOString().split('T')[0];
    const checked = fulfilled(
      await Promise.allSettled(
        candidates.map(async ({ type, tmdbId, similarTo }) => ({
          details: await this.getDetails(type, tmdbId),
          similarTo,
        })),
      ),
    );

    return checked
      .flatMap(({ details, similarTo }) => {
        const { tmdbId, type, title, releaseDate, rating, genres } = details;
        return releaseDate &&
          releaseDate <= today &&
          matchesTheme(details, theme)
          ? [{ tmdbId, type, title, releaseDate, rating, genres, similarTo }]
          : [];
      })
      .slice(0, THEME_CANDIDATES_LIMIT);
  }

  private async getSimilar(anchor: ThemeAnchor): Promise<SimilarTitle[]> {
    const items =
      anchor.type === MediaType.MOVIE
        ? (
            await this.tmdbService.getMovieRecommendations(anchor.tmdbId)
          ).results.map(summarizeMovie)
        : (
            await this.tmdbService.getTVShowRecommendations(anchor.tmdbId)
          ).results.map(summarizeTvShow);

    return items.map((item, rank) => ({
      ...item,
      rank,
      similarTo: [`${anchor.title} (rated ${anchor.userRating})`],
    }));
  }

  private async getDetails(type: MediaType, tmdbId: number) {
    return type === MediaType.MOVIE
      ? describeMovie(await this.tmdbService.movieDetails(tmdbId))
      : describeTvShow(await this.tmdbService.getTVShowDetails(tmdbId));
  }

  /** Merges repeated titles and orders them by the number of matching favorites, then by TMDB position. */
  private mergeSimilar(items: SimilarTitle[]): SimilarTitle[] {
    const merged = new Map<string, SimilarTitle>();

    for (const item of items) {
      const key = toMediaKey(item.type, item.tmdbId);
      const existing = merged.get(key);
      merged.set(
        key,
        existing
          ? {
              ...existing,
              rank: Math.min(existing.rank, item.rank),
              similarTo: [...existing.similarTo, ...item.similarTo],
            }
          : item,
      );
    }

    return [...merged.values()].sort(
      (a, b) => b.similarTo.length - a.similarTo.length || a.rank - b.rank,
    );
  }
}
