import { MediaType } from 'src/entities';

import { MovieDto } from './movies-response.dto';

export interface PersonSearchResultDto {
  id: number;
  name: string;
  knownForDepartment: string | null;
}

export interface CompanyDto {
  id: number;
  name: string;
  originCountry: string | null;
}

export interface NamedEntityDto {
  id: number;
  name: string;
}

export interface PersonCreditDto {
  id: number;
  type: MediaType;
  title: string;
  releaseDate: string | null;
  role: string | null;
  voteAverage: number;
  voteCount: number;
}

export interface CombinedCreditsResponseDto {
  cast: PersonCreditDto[];
  crew: PersonCreditDto[];
}

export interface CollectionDetailsResponseDto {
  id: number;
  name: string;
  overview: string | null;
  parts: MovieDto[];
}
