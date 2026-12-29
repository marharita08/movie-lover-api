import { Language } from 'src/entities';

export enum DiscoverSortBy {
  POPULARITY = 'popularity',
  RATING = 'rating',
  RELEASE_DATE = 'release_date',
}

export enum KeywordMatchMode {
  ALL = 'all',
  ANY = 'any',
}

export interface DiscoverFiltersDto {
  genreIds?: number[];
  keywordIds?: number[];
  keywordMode?: KeywordMatchMode;
  personIds?: number[];
  companyIds?: number[];
  originCountry?: string;
  originalLanguage?: string;
  releaseDateFrom?: string;
  releaseDateTo?: string;
  sortBy?: DiscoverSortBy;
  minVoteCount?: number;
  page?: number;
  language?: Language;
}
