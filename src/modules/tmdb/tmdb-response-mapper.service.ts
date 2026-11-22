import { Injectable } from '@nestjs/common';

import { MediaType } from 'src/entities';
import { TraceCalls } from 'src/tracing/trace-calls.decorator';

import {
  CollectionDetailsResponseDto,
  CombinedCreditsResponseDto,
  CompanyDto,
  CreditsResponseDto,
  MovieDetailsResponseDto,
  MovieDto,
  MoviesResponseDto,
  MultiSearchMediaType,
  MultiSearchResponseDto,
  PaginatedResponseDto,
  PersonCreditDto,
  PersonResponseDto,
  PersonSearchResultDto,
  TmdbAggregateCreditsResponseDto,
  TmdbCollectionDetailsResponseDto,
  TmdbCombinedCreditsResponseDto,
  TmdbCompanyDto,
  TmdbCreditsResponseDto,
  TmdbMovieDetailsResponseDto,
  TMDBMovieDto,
  TMDBMoviesResponseDto,
  TmdbMultiSearchResponseDto,
  TmdbPaginatedResponseDto,
  TmdbPersonCreditDto,
  TmdbPersonResponseDto,
  TmdbPersonSearchResultDto,
  TmdbTvShowDetailsResponseDto,
  TmdbTvShowResponseDto,
  TvShowDetailsResponseDto,
  TvShowResponseDto,
} from './dto';

@Injectable()
@TraceCalls()
export class TmdbResponseMapperService {
  mapMovieDetails(
    tmdbMovieDetails: TmdbMovieDetailsResponseDto,
  ): MovieDetailsResponseDto {
    return {
      adult: tmdbMovieDetails.adult,
      backdropPath: tmdbMovieDetails.backdrop_path,
      belongsToCollection: tmdbMovieDetails.belongs_to_collection
        ? {
            id: tmdbMovieDetails.belongs_to_collection.id,
            name: tmdbMovieDetails.belongs_to_collection.name,
            posterPath: tmdbMovieDetails.belongs_to_collection.poster_path,
            backdropPath: tmdbMovieDetails.belongs_to_collection.backdrop_path,
          }
        : null,
      budget: tmdbMovieDetails.budget,
      genres: tmdbMovieDetails.genres,
      homepage: tmdbMovieDetails.homepage,
      id: tmdbMovieDetails.id,
      imdbId: tmdbMovieDetails.imdb_id,
      originalLanguage: tmdbMovieDetails.original_language,
      originalTitle: tmdbMovieDetails.original_title,
      overview: tmdbMovieDetails.overview,
      popularity: tmdbMovieDetails.popularity,
      posterPath: tmdbMovieDetails.poster_path,
      productionCompanies: (tmdbMovieDetails.production_companies || []).map(
        (company) => ({
          id: company.id,
          logoPath: company.logo_path,
          name: company.name,
          originCountry: company.origin_country,
        }),
      ),
      productionCountries: (tmdbMovieDetails.production_countries || []).map(
        (country) => ({
          iso31661: country.iso_3166_1,
          name: country.name,
        }),
      ),
      releaseDate: tmdbMovieDetails.release_date,
      revenue: tmdbMovieDetails.revenue,
      runtime: tmdbMovieDetails.runtime,
      spokenLanguages: (tmdbMovieDetails.spoken_languages || []).map(
        (language) => ({
          iso6391: language.iso_639_1,
          name: language.name,
          englishName: language.english_name,
        }),
      ),
      status: tmdbMovieDetails.status,
      tagline: tmdbMovieDetails.tagline,
      title: tmdbMovieDetails.title,
      video: tmdbMovieDetails.video,
      voteAverage: tmdbMovieDetails.vote_average,
      voteCount: tmdbMovieDetails.vote_count,
      keywords: (tmdbMovieDetails.keywords?.keywords || []).map((keyword) => ({
        id: keyword.id,
        name: keyword.name,
      })),
    };
  }

  mapMoviesResponse(data: TMDBMoviesResponseDto): MoviesResponseDto {
    return {
      page: data.page,
      results: data.results.map((movie) => this.mapMovie(movie)),
      totalPages: data.total_pages,
      totalResults: data.total_results,
    };
  }

  mapMovie(movie: TMDBMovieDto): MovieDto {
    return {
      adult: movie.adult,
      backdropPath: movie.backdrop_path,
      genreIds: movie.genre_ids,
      id: movie.id,
      originalLanguage: movie.original_language,
      originalTitle: movie.original_title,
      overview: movie.overview,
      popularity: movie.popularity,
      posterPath: movie.poster_path,
      releaseDate: movie.release_date,
      title: movie.title,
      video: movie.video,
      voteAverage: movie.vote_average,
      voteCount: movie.vote_count,
    };
  }

  mapTvShow(tvShow: TmdbTvShowResponseDto): TvShowResponseDto {
    return {
      backdropPath: tvShow.backdrop_path,
      firstAirDate: tvShow.first_air_date,
      genreIds: tvShow.genre_ids,
      id: tvShow.id,
      name: tvShow.name,
      originCountry: tvShow.origin_country,
      originalLanguage: tvShow.original_language,
      originalName: tvShow.original_name,
      overview: tvShow.overview,
      popularity: tvShow.popularity,
      posterPath: tvShow.poster_path,
      voteAverage: tvShow.vote_average,
      voteCount: tvShow.vote_count,
    };
  }

  mapTvShowDetails(
    tmdbTvShowDetails: TmdbTvShowDetailsResponseDto,
  ): TvShowDetailsResponseDto {
    return {
      adult: tmdbTvShowDetails.adult,
      backdropPath: tmdbTvShowDetails.backdrop_path,
      createdBy: (tmdbTvShowDetails.created_by || []).map((person) => ({
        id: person.id,
        name: person.name,
        profilePath: person.profile_path,
      })),
      episodeRunTime: tmdbTvShowDetails.episode_run_time,
      firstAirDate: tmdbTvShowDetails.first_air_date,
      genres: tmdbTvShowDetails.genres,
      homepage: tmdbTvShowDetails.homepage,
      id: tmdbTvShowDetails.id,
      inProduction: tmdbTvShowDetails.in_production,
      languages: tmdbTvShowDetails.languages,
      lastAirDate: tmdbTvShowDetails.last_air_date,
      name: tmdbTvShowDetails.name,
      numberOfEpisodes: tmdbTvShowDetails.number_of_episodes,
      numberOfSeasons: tmdbTvShowDetails.number_of_seasons,
      originCountry: tmdbTvShowDetails.origin_country,
      originalLanguage: tmdbTvShowDetails.original_language,
      originalName: tmdbTvShowDetails.original_name,
      overview: tmdbTvShowDetails.overview,
      popularity: tmdbTvShowDetails.popularity,
      posterPath: tmdbTvShowDetails.poster_path,
      productionCompanies: (tmdbTvShowDetails.production_companies || []).map(
        (company) => ({
          id: company.id,
          logoPath: company.logo_path,
          name: company.name,
          originCountry: company.origin_country,
        }),
      ),
      productionCountries: (tmdbTvShowDetails.production_countries || []).map(
        (country) => ({
          iso31661: country.iso_3166_1,
          name: country.name,
        }),
      ),
      seasons: (tmdbTvShowDetails.seasons || []).map((season) => ({
        airDate: season.air_date,
        episodeCount: season.episode_count,
        id: season.id,
        name: season.name,
        overview: season.overview,
        posterPath: season.poster_path,
        seasonNumber: season.season_number,
        voteAverage: season.vote_average,
      })),
      spokenLanguages: (tmdbTvShowDetails.spoken_languages || []).map(
        (language) => ({
          englishName: language.english_name,
          iso6391: language.iso_639_1,
          name: language.name,
        }),
      ),
      nextEpisodeToAir: tmdbTvShowDetails.next_episode_to_air
        ? {
            airDate: tmdbTvShowDetails.next_episode_to_air.air_date,
          }
        : null,
      status: tmdbTvShowDetails.status,
      tagline: tmdbTvShowDetails.tagline,
      type: tmdbTvShowDetails.type,
      voteAverage: tmdbTvShowDetails.vote_average,
      voteCount: tmdbTvShowDetails.vote_count,
      imdbId: tmdbTvShowDetails.external_ids?.imdb_id,
      keywords: (tmdbTvShowDetails.keywords?.results || []).map((keyword) => ({
        id: keyword.id,
        name: keyword.name,
      })),
    };
  }

  mapCredits(
    data: TmdbCreditsResponseDto | TmdbAggregateCreditsResponseDto,
  ): CreditsResponseDto {
    return {
      id: data.id,
      cast: (data.cast || []).map((castMember) => {
        let character = '';
        if ('character' in castMember) {
          character = castMember.character;
        } else if ('roles' in castMember && castMember.roles.length > 0) {
          character = castMember.roles[0].character;
        }

        return {
          id: castMember.id,
          name: castMember.name,
          character,
          profilePath: castMember.profile_path,
          order: castMember.order,
        };
      }),
      crew: (data.crew || []).map((crewMember) => {
        let job = '';
        if ('job' in crewMember) {
          job = crewMember.job;
        } else if ('jobs' in crewMember && crewMember.jobs.length > 0) {
          job = crewMember.jobs[0].job;
        }

        return {
          id: crewMember.id,
          name: crewMember.name,
          job,
          department: crewMember.department,
          profilePath: crewMember.profile_path,
        };
      }),
    };
  }

  mapPerson(data: TmdbPersonResponseDto): PersonResponseDto {
    return {
      adult: data.adult,
      alsoKnownAs: data.also_known_as,
      biography: data.biography,
      birthday: data.birthday,
      deathday: data.deathday,
      gender: data.gender,
      homepage: data.homepage,
      id: data.id,
      imdbId: data.imdb_id,
      knownForDepartment: data.known_for_department,
      name: data.name,
      placeOfBirth: data.place_of_birth,
      popularity: data.popularity,
      profilePath: data.profile_path,
    };
  }

  mapMultiSearch(data: TmdbMultiSearchResponseDto): MultiSearchResponseDto {
    return {
      page: data.page,
      results: data.results.map((result) => {
        if (result.media_type === MultiSearchMediaType.MOVIE) {
          return {
            ...this.mapMovie(result as TMDBMovieDto),
            mediaType: result.media_type,
          };
        } else if (result.media_type === MultiSearchMediaType.TV) {
          return {
            ...this.mapTvShow(result as TmdbTvShowResponseDto),
            mediaType: result.media_type,
          };
        } else {
          return {
            ...this.mapPerson(result as TmdbPersonResponseDto),
            mediaType: result.media_type,
          };
        }
      }),
      totalPages: data.total_pages,
      totalResults: data.total_results,
    };
  }

  mapTvShows(
    data: TmdbPaginatedResponseDto<TmdbTvShowResponseDto>,
  ): PaginatedResponseDto<TvShowResponseDto> {
    return {
      page: data.page,
      results: data.results.map((tvShow) => this.mapTvShow(tvShow)),
      totalPages: data.total_pages,
      totalResults: data.total_results,
    };
  }

  mapPersonSearch(
    data: TmdbPaginatedResponseDto<TmdbPersonSearchResultDto>,
  ): PaginatedResponseDto<PersonSearchResultDto> {
    return {
      page: data.page,
      results: data.results.map((person) => ({
        id: person.id,
        name: person.name,
        knownForDepartment: person.known_for_department ?? null,
      })),
      totalPages: data.total_pages,
      totalResults: data.total_results,
    };
  }

  mapCompanySearch(
    data: TmdbPaginatedResponseDto<TmdbCompanyDto>,
  ): PaginatedResponseDto<CompanyDto> {
    return {
      page: data.page,
      results: data.results.map((company) => ({
        id: company.id,
        name: company.name,
        originCountry: company.origin_country || null,
      })),
      totalPages: data.total_pages,
      totalResults: data.total_results,
    };
  }

  mapCombinedCredits(
    data: TmdbCombinedCreditsResponseDto,
  ): CombinedCreditsResponseDto {
    return {
      cast: this.mapPersonCredits(data.cast, (credit) => credit.character),
      crew: this.mapPersonCredits(data.crew, (credit) => credit.job),
    };
  }

  mapCollectionDetails(
    data: TmdbCollectionDetailsResponseDto,
  ): CollectionDetailsResponseDto {
    return {
      id: data.id,
      name: data.name,
      overview: data.overview,
      parts: (data.parts || []).map((part) => this.mapMovie(part)),
    };
  }

  private mapPersonCredits(
    credits: TmdbPersonCreditDto[] | undefined,
    getRole: (credit: TmdbPersonCreditDto) => string | undefined,
  ): PersonCreditDto[] {
    const mediaTypes: string[] = Object.values(MediaType);

    return (credits || [])
      .filter((credit) => mediaTypes.includes(credit.media_type))
      .map((credit) => ({
        id: credit.id,
        type: credit.media_type as MediaType,
        title: credit.title ?? credit.name ?? '',
        releaseDate: credit.release_date || credit.first_air_date || null,
        role: getRole(credit) || null,
        voteAverage: credit.vote_average,
        voteCount: credit.vote_count,
      }));
  }
}
