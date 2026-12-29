import { MediaType } from 'src/entities';

import {
  DimensionStat,
  ListBreakdown,
  RatedTitle,
  RatingSummary,
} from './library-stats.dto';

export interface LibraryItem {
  tmdbId: number | null;
  title: string;
  type: MediaType;
  year: number | null;
  genres: string[];
  originalLanguage: string | null;
  collectionName: string | null;
  imdbRating: number | null;
  userRating: number | null;
  dateRated: string | null;
  lists: string[];
}

export interface TasteDataLimits {
  titles: number;
  genres: number;
  keywords: number;
  directors: number;
}

export interface TasteData {
  averageRating: number | null;
  favoriteTitles: RatedTitle[];
  genres: DimensionStat[];
  keywords: DimensionStat[];
  directors: DimensionStat[];
}

export interface LibraryQueryResult {
  results: LibraryItem[];
  totalResults: number;
  nextOffset: number | null;
}

export interface LibraryProfile {
  summary: RatingSummary;
  lists: ListBreakdown[];
  genres: DimensionStat[];
  directors: DimensionStat[];
  actors: DimensionStat[];
  countries: DimensionStat[];
  decades: DimensionStat[];
  languages: DimensionStat[];
  keywords: DimensionStat[];
  topRated: RatedTitle[];
  lowestRated: RatedTitle[];
  recentlyRated: RatedTitle[];
}
