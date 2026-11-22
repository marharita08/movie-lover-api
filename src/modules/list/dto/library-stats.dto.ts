import { MediaType } from 'src/entities';

export enum LibraryStatsDimension {
  GENRE = 'genre',
  DIRECTOR = 'director',
  ACTOR = 'actor',
  COUNTRY = 'country',
  DECADE = 'decade',
  LANGUAGE = 'language',
  KEYWORD = 'keyword',
}

export enum RatedTitlesOrder {
  TOP = 'top',
  LOWEST = 'lowest',
  RECENT = 'recent',
}

export interface DimensionStat {
  name: string;
  count: number;
  ratedCount: number;
  averageRating: number | null;
}

export interface ListBreakdown {
  name: string;
  itemCount: number;
  ratedCount: number;
  averageRating: number | null;
}

export interface RatingSummary {
  total: number;
  ratedCount: number;
  averageRating: number | null;
}

export interface RatedTitle {
  tmdbId: number | null;
  title: string;
  type: MediaType;
  year: number | null;
  userRating: number;
  dateRated: string | null;
}

export interface RatingTrend {
  period: string;
  ratedCount: number;
  averageRating: number | null;
  topGenres: string[];
}

export interface RatingTrends {
  byYear: RatingTrend[];
  recent: RatingTrend | null;
}
