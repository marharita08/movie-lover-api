import { MediaType } from 'src/entities';

import {
  MovieDetailsResponseDto,
  MovieDto,
  TvShowDetailsResponseDto,
  TvShowResponseDto,
} from '../../tmdb/dto';
import {
  TOOL_COMPANIES_LIMIT,
  TOOL_DETAILS_OVERVIEW_MAX_LENGTH,
  TOOL_KEYWORDS_LIMIT,
  TOOL_OVERVIEW_MAX_LENGTH,
} from '../const/const';

export interface MediaSummary {
  tmdbId: number;
  type: MediaType;
  title: string;
  originalTitle?: string;
  releaseDate: string | null;
  rating: number;
  votes: number;
  overview: string;
}

export const truncate = (
  text: string | null | undefined,
  maxLength: number,
) => {
  if (!text) return '';
  return text.length > maxLength ? `${text.slice(0, maxLength)}…` : text;
};

const originalTitleIfDifferent = (title: string, originalTitle: string) =>
  originalTitle && originalTitle !== title ? { originalTitle } : {};

export const summarizeMovie = (movie: MovieDto): MediaSummary => ({
  tmdbId: movie.id,
  type: MediaType.MOVIE,
  title: movie.title,
  ...originalTitleIfDifferent(movie.title, movie.originalTitle),
  releaseDate: movie.releaseDate || null,
  rating: movie.voteAverage,
  votes: movie.voteCount,
  overview: truncate(movie.overview, TOOL_OVERVIEW_MAX_LENGTH),
});

export const summarizeTvShow = (tvShow: TvShowResponseDto): MediaSummary => ({
  tmdbId: tvShow.id,
  type: MediaType.TV,
  title: tvShow.name,
  ...originalTitleIfDifferent(tvShow.name, tvShow.originalName),
  releaseDate: tvShow.firstAirDate || null,
  rating: tvShow.voteAverage,
  votes: tvShow.voteCount,
  overview: truncate(tvShow.overview, TOOL_OVERVIEW_MAX_LENGTH),
});

export const describeMovie = (movie: MovieDetailsResponseDto) => ({
  tmdbId: movie.id,
  type: MediaType.MOVIE,
  title: movie.title,
  ...originalTitleIfDifferent(movie.title, movie.originalTitle),
  releaseDate: movie.releaseDate || null,
  status: movie.status,
  runtime: movie.runtime,
  genres: movie.genres.map((genre) => genre.name),
  keywords: movie.keywords
    .slice(0, TOOL_KEYWORDS_LIMIT)
    .map((keyword) => keyword.name),
  collection: movie.belongsToCollection
    ? {
        id: movie.belongsToCollection.id,
        name: movie.belongsToCollection.name,
      }
    : null,
  originalLanguage: movie.originalLanguage,
  countries: movie.productionCountries.map((country) => country.iso31661),
  companies: movie.productionCompanies
    .slice(0, TOOL_COMPANIES_LIMIT)
    .map((company) => ({ id: company.id, name: company.name })),
  rating: movie.voteAverage,
  votes: movie.voteCount,
  tagline: movie.tagline,
  overview: truncate(movie.overview, TOOL_DETAILS_OVERVIEW_MAX_LENGTH),
});

export const describeTvShow = (tvShow: TvShowDetailsResponseDto) => ({
  tmdbId: tvShow.id,
  type: MediaType.TV,
  title: tvShow.name,
  ...originalTitleIfDifferent(tvShow.name, tvShow.originalName),
  releaseDate: tvShow.firstAirDate || null,
  lastAirDate: tvShow.lastAirDate || null,
  status: tvShow.status,
  inProduction: tvShow.inProduction,
  numberOfSeasons: tvShow.numberOfSeasons,
  createdBy: tvShow.createdBy.map((person) => ({
    id: person.id,
    name: person.name,
  })),
  genres: tvShow.genres.map((genre) => genre.name),
  keywords: tvShow.keywords
    .slice(0, TOOL_KEYWORDS_LIMIT)
    .map((keyword) => keyword.name),
  originalLanguage: tvShow.originalLanguage,
  countries: tvShow.originCountry,
  companies: tvShow.productionCompanies
    .slice(0, TOOL_COMPANIES_LIMIT)
    .map((company) => ({ id: company.id, name: company.name })),
  rating: tvShow.voteAverage,
  votes: tvShow.voteCount,
  tagline: tvShow.tagline,
  overview: truncate(tvShow.overview, TOOL_DETAILS_OVERVIEW_MAX_LENGTH),
});
