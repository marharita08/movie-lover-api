import { TMDBMovieDto } from './tmdb-movies-response.dto';

export interface TmdbPersonSearchResultDto {
  id: number;
  name: string;
  known_for_department: string | null;
}

export interface TmdbCompanyDto {
  id: number;
  name: string;
  origin_country: string | null;
}

export interface TmdbNamedEntityDto {
  id: number;
  name: string;
}

export interface TmdbGenresResponseDto {
  genres: TmdbNamedEntityDto[];
}

export interface TmdbPersonCreditDto {
  id: number;
  media_type: string;
  title?: string;
  name?: string;
  release_date?: string;
  first_air_date?: string;
  character?: string;
  job?: string;
  vote_average: number;
  vote_count: number;
}

export interface TmdbCombinedCreditsResponseDto {
  cast: TmdbPersonCreditDto[];
  crew: TmdbPersonCreditDto[];
}

export interface TmdbCollectionDetailsResponseDto {
  id: number;
  name: string;
  overview: string | null;
  parts: TMDBMovieDto[];
}
