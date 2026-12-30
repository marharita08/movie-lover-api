import { ListStatus, MediaType } from 'src/entities';

export class ListResponseDto {
  id: string;
  name: string;
  userId: string;
  totalItems: number;
  status: ListStatus;
  /** Reason the last import failed, set for `failed` lists and for `completed` lists with partially imported data. */
  errorMessage: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export class ListsPageResponseDto {
  results: ListResponseDto[];
  totalPages: number;
  page: number;
  totalResults: number;
}

export class PersonStatDto {
  /** TMDB id of the person. */
  id: string;
  name: string;
  profilePath: string;
  itemCount: number;
  /** Comma-separated titles of the list items with this person. */
  titles: string;
}

export class PersonStatsResponseDto {
  results: PersonStatDto[];
  totalPages: number;
  page: number;
  totalResults: number;
}

export class ListMediaItemDto {
  /** TMDB id of the movie or TV show. */
  id: number;
  title: string;
  posterPath: string;
  type: MediaType;
  imdbId: string;
}

export class ListMediaItemsResponseDto {
  results: ListMediaItemDto[];
  totalPages: number;
  page: number;
  totalResults: number;
}

export class UpcomingTvShowDto {
  /** TMDB id of the TV show. */
  id: number;
  title: string;
  posterPath: string;
}

export class UpcomingTvShowsResponseDto {
  results: UpcomingTvShowDto[];
  totalPages: number;
  page: number;
  totalResults: number;
}

export class AmountStatsResponseDto {
  total: number;
  /** Total movie runtime in minutes, as a numeric string, or null when there are no movies. */
  totalMoviesRuntime: string | null;
  /** Total TV show runtime in minutes, as a numeric string, or null when there are no TV shows. */
  totalTVShowsRuntime: string | null;
  /** Sum of movie and TV show runtime in minutes. */
  totalRuntime: number;
}
