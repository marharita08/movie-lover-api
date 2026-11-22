import {
  GenreDto,
  KeywordDto,
  ProductionCompanyDto,
  ProductionCountryDto,
  SpokenLanguageDto,
} from './movie-details-response.dto';

export class CreatorDto {
  id: number;
  name: string;
  profilePath: string | null;
}

export class NextEpisodeDto {
  airDate: string;
}

export class SeasonDto {
  airDate: string | null;
  episodeCount: number;
  id: number;
  name: string;
  overview: string;
  posterPath: string | null;
  seasonNumber: number;
  voteAverage: number;
}

export class TvShowDetailsResponseDto {
  adult: boolean;
  backdropPath: string | null;
  createdBy: CreatorDto[];
  episodeRunTime: number[];
  firstAirDate: string;
  genres: GenreDto[];
  nextEpisodeToAir: NextEpisodeDto | null;
  homepage: string;
  id: number;
  inProduction: boolean;
  languages: string[];
  lastAirDate: string;
  name: string;
  numberOfEpisodes: number;
  numberOfSeasons: number;
  originCountry: string[];
  originalLanguage: string;
  originalName: string;
  overview: string;
  popularity: number;
  posterPath: string | null;
  productionCompanies: ProductionCompanyDto[];
  productionCountries: ProductionCountryDto[];
  seasons: SeasonDto[];
  spokenLanguages: SpokenLanguageDto[];
  status: string;
  tagline: string;
  type: string;
  voteAverage: number;
  voteCount: number;
  imdbId: string | null;
  keywords: KeywordDto[];
}
