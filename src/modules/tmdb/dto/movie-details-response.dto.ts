export class CollectionDto {
  id: number;
  name: string;
  posterPath: string | null;
  backdropPath: string | null;
}

export class KeywordDto {
  id: number;
  name: string;
}

export class GenreDto {
  id: number;
  name: string;
}

export class ProductionCompanyDto {
  id: number;
  logoPath: string | null;
  name: string;
  originCountry: string;
}

export class ProductionCountryDto {
  iso31661: string;
  name: string;
}

export class SpokenLanguageDto {
  iso6391: string;
  name: string;
  englishName: string;
}

export class MovieDetailsResponseDto {
  adult: boolean;
  backdropPath: string | null;
  belongsToCollection: CollectionDto | null;
  budget: number;
  genres: GenreDto[];
  homepage: string | null;
  id: number;
  imdbId: string | null;
  originalLanguage: string;
  originalTitle: string;
  overview: string | null;
  popularity: number;
  posterPath: string | null;
  productionCompanies: ProductionCompanyDto[];
  productionCountries: ProductionCountryDto[];
  releaseDate: string | null;
  revenue: number;
  runtime: number | null;
  spokenLanguages: SpokenLanguageDto[];
  status: string;
  tagline: string | null;
  title: string;
  video: boolean;
  voteAverage: number;
  voteCount: number;
  keywords: KeywordDto[];
}
