import { CACHE_MANAGER } from '@nestjs/cache-manager';
import {
  HttpStatus,
  Inject,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import axios, { AxiosInstance } from 'axios';
import rateLimit from 'axios-rate-limit';
import type { Cache } from 'cache-manager';

import { tmdbConfig } from 'src/config';
import { TranslationKeys } from 'src/const/translations/keys';
import { Language, MediaType } from 'src/entities';
import { TranslationService } from 'src/modules/translation/translation.service';
import { TraceCalls } from 'src/tracing/trace-calls.decorator';
import { describeError, errorStack, toSnakeCase } from 'src/utils';

import {
  CastMemberDto,
  CollectionDetailsResponseDto,
  CombinedCreditsResponseDto,
  CompanyDto,
  CreditsResponseDto,
  CrewMemberDto,
  DiscoverFiltersDto,
  DiscoverMoviesQueryDto,
  DiscoverSortBy,
  KeywordMatchMode,
  MovieDetailsResponseDto,
  MovieSearchQueryDto,
  MoviesResponseDto,
  MultiSearchQueryDto,
  MultiSearchResponseDto,
  NamedEntityDto,
  PersonResponseDto,
  PersonSearchResultDto,
  TmdbCollectionDetailsResponseDto,
  TmdbCombinedCreditsResponseDto,
  TmdbCompanyDto,
  TmdbCreditsResponseDto,
  TmdbFindResponseDto,
  TmdbGenresResponseDto,
  TmdbMovieDetailsResponseDto,
  TMDBMoviesResponseDto,
  TmdbMultiSearchResponseDto,
  TmdbNamedEntityDto,
  TmdbPaginatedResponseDto,
  TmdbPersonResponseDto,
  TmdbPersonSearchResultDto,
  TmdbTvShowDetailsResponseDto,
  TmdbTvShowResponseDto,
  TvShowDetailsResponseDto,
  TvShowResponseDto,
} from './dto';
import { TmdbResponseMapperService } from './tmdb-response-mapper.service';
import { DISCOVER_CACHE_TTL_MS, DISCOVER_SORT_FIELDS } from './const/discover';
import { FindMediaResponseDto } from './dto/find-media-response.dto';
import { PaginatedResponseDto } from './dto/paginated-response.dto';
import { TvShowSearchQueryDto } from './dto/tv-show-search-query.dto';

@Injectable()
@TraceCalls()
export class TmdbService {
  private readonly http: AxiosInstance;
  private readonly logger = new Logger(TmdbService.name);

  constructor(
    @Inject(CACHE_MANAGER) private cacheManager: Cache,
    @Inject(tmdbConfig.KEY)
    private readonly config: ConfigType<typeof tmdbConfig>,
    private readonly tmdbResponseMapperService: TmdbResponseMapperService,
    private readonly i18n: TranslationService,
  ) {
    const axiosInstance = axios.create({
      baseURL: this.config.url,
      headers: {
        accept: 'application/json',
        Authorization: `Bearer ${this.config.token}`,
      },
      timeout: 10000,
    });

    this.http = rateLimit(axiosInstance, {
      maxRequests: 40,
      perMilliseconds: 1000,
    });
  }

  async discoverMovies(
    query: DiscoverMoviesQueryDto,
  ): Promise<MoviesResponseDto> {
    const language = query.language || Language.ENGLISH;
    const shouldCache = !query.page || query.page <= 5;

    const updatedQuery = { ...query, language };

    if (!shouldCache) {
      return this.fetchDiscoverMoviesFromApi(updatedQuery);
    }

    const cacheKey = this.generateCacheKey('discover:movies', updatedQuery);
    const cached = await this.cacheManager.get(cacheKey);

    if (cached) {
      return cached as MoviesResponseDto;
    }

    const data = await this.fetchDiscoverMoviesFromApi(updatedQuery);
    await this.cacheManager.set(cacheKey, data, 3600000);

    return data;
  }

  async fetchDiscoverMoviesFromApi(
    query: DiscoverMoviesQueryDto,
  ): Promise<MoviesResponseDto> {
    try {
      const params = this.prepareQueryParams(query);
      const { data } = await this.http.get<TMDBMoviesResponseDto>(
        '/discover/movie',
        { params },
      );
      return this.tmdbResponseMapperService.mapMoviesResponse(data);
    } catch (error) {
      this.logger.error(
        `Error fetching movies: ${describeError(error)}`,
        errorStack(error),
      );
      throw new InternalServerErrorException(
        axios.isAxiosError(error) && error.response?.data?.status_message
          ? error.response.data.status_message
          : this.i18n.t(TranslationKeys.ERROR_MOVIES_FETCH_FAILED),
      );
    }
  }

  async movieDetails(id: number, language: Language = Language.ENGLISH) {
    const cacheKey = `movie:${id}:${language}`;

    const cached = await this.cacheManager.get(cacheKey);
    if (cached) {
      return cached as MovieDetailsResponseDto;
    }

    try {
      const { data } = await this.http.get<TmdbMovieDetailsResponseDto>(
        `/movie/${id}`,
        { params: { append_to_response: 'keywords', language } },
      );
      const mapped = this.tmdbResponseMapperService.mapMovieDetails(data);

      await this.cacheManager.set(cacheKey, mapped);

      return mapped;
    } catch (error) {
      this.logger.error(
        `Error fetching movie details ${id}: ${describeError(error)}`,
        errorStack(error),
      );

      if (
        axios.isAxiosError(error) &&
        error.response?.status === HttpStatus.NOT_FOUND
      ) {
        throw new NotFoundException(
          error.response.data?.status_message ||
            this.i18n.t(TranslationKeys.ERROR_MOVIE_NOT_FOUND),
        );
      }

      throw new InternalServerErrorException(
        axios.isAxiosError(error) && error.response?.data?.status_message
          ? error.response.data.status_message
          : this.i18n.t(TranslationKeys.ERROR_MOVIE_DETAILS_FETCH_FAILED),
      );
    }
  }

  async findMediaByImdbId(
    imdbId: string,
    language: Language = Language.ENGLISH,
  ): Promise<FindMediaResponseDto | null> {
    const cacheKey = `media:${imdbId}:${language}`;

    const cached = await this.cacheManager.get(cacheKey);
    if (cached) {
      return cached as FindMediaResponseDto;
    }

    try {
      const { data } = await this.http.get<TmdbFindResponseDto>(
        `/find/${imdbId}`,
        {
          params: { external_source: 'imdb_id', language },
        },
      );

      if (data.movie_results?.length > 0) {
        const mapped = {
          type: MediaType.MOVIE,
          data: this.tmdbResponseMapperService.mapMovie(data.movie_results[0]),
        };

        await this.cacheManager.set(cacheKey, mapped);

        return mapped;
      }

      if (data.tv_results?.length > 0) {
        const mapped = {
          type: MediaType.TV,
          data: this.tmdbResponseMapperService.mapTvShow(data.tv_results[0]),
        };

        await this.cacheManager.set(cacheKey, mapped);

        return mapped;
      }

      return null;
    } catch (error) {
      this.logger.error(
        `Error finding media by IMDB ID ${imdbId}: ${describeError(error)}`,
        errorStack(error),
      );
      return null;
    }
  }

  async getTVShowDetails(
    tvShowId: number,
    language: Language = Language.ENGLISH,
  ): Promise<TvShowDetailsResponseDto> {
    const cacheKey = `tv:${tvShowId}:${language}`;

    const cached = await this.cacheManager.get(cacheKey);
    if (cached) {
      return cached as TvShowDetailsResponseDto;
    }

    try {
      const { data } = await this.http.get<TmdbTvShowDetailsResponseDto>(
        `/tv/${tvShowId}`,
        {
          params: { append_to_response: 'external_ids,keywords', language },
        },
      );

      const mapped = this.tmdbResponseMapperService.mapTvShowDetails(data);

      await this.cacheManager.set(cacheKey, mapped);

      return mapped;
    } catch (error) {
      this.logger.error(
        `Error getting TV show details ${tvShowId}: ${describeError(error)}`,
        errorStack(error),
      );

      if (
        axios.isAxiosError(error) &&
        error.response?.status === HttpStatus.NOT_FOUND
      ) {
        throw new NotFoundException(
          error.response.data?.status_message ||
            this.i18n.t(TranslationKeys.ERROR_TV_SHOW_NOT_FOUND),
        );
      }

      throw new InternalServerErrorException(
        axios.isAxiosError(error) && error.response?.data?.status_message
          ? error.response.data.status_message
          : this.i18n.t(TranslationKeys.ERROR_TV_SHOW_DETAILS_FETCH_FAILED),
      );
    }
  }

  async getMovieCredits(
    movieId: number,
    language: Language = Language.ENGLISH,
  ): Promise<CreditsResponseDto | null> {
    const cacheKey = `movie-credits:${movieId}:${language}`;

    const cached = await this.cacheManager.get(cacheKey);
    if (cached) {
      return cached as CreditsResponseDto;
    }

    try {
      const { data } = await this.http.get<TmdbCreditsResponseDto>(
        `/movie/${movieId}/credits`,
        { params: { language } },
      );
      const mapped = this.tmdbResponseMapperService.mapCredits(data);

      await this.cacheManager.set(cacheKey, mapped);

      return mapped;
    } catch (error) {
      this.logger.error(
        `Error getting movie credits ${movieId}: ${describeError(error)}`,
        errorStack(error),
      );
      return null;
    }
  }

  async getTVShowCredits(
    tvShowId: number,
    language: Language = Language.ENGLISH,
  ): Promise<CreditsResponseDto | null> {
    const cacheKey = `tv-credits:${tvShowId}:${language}`;

    const cached = await this.cacheManager.get(cacheKey);
    if (cached) {
      return cached as CreditsResponseDto;
    }

    try {
      const { data } = await this.http.get<TmdbCreditsResponseDto>(
        `/tv/${tvShowId}/aggregate_credits`,
        { params: { language } },
      );
      const mapped = this.tmdbResponseMapperService.mapCredits(data);

      await this.cacheManager.set(cacheKey, mapped);

      return mapped;
    } catch (error) {
      this.logger.error(
        `Error getting TV show credits ${tvShowId}: ${describeError(error)}`,
        errorStack(error),
      );
      return null;
    }
  }

  async getPerson(
    personId: number,
    language: Language = Language.ENGLISH,
  ): Promise<PersonResponseDto> {
    const cacheKey = `person:${personId}:${language}`;

    const cached = await this.cacheManager.get(cacheKey);
    if (cached) {
      return cached as PersonResponseDto;
    }

    try {
      const { data } = await this.http.get<TmdbPersonResponseDto>(
        `/person/${personId}`,
        { params: { language } },
      );
      const mapped = this.tmdbResponseMapperService.mapPerson(data);

      await this.cacheManager.set(cacheKey, mapped);

      return mapped;
    } catch (error) {
      this.logger.error(
        `Error getting person ${personId}: ${describeError(error)}`,
        errorStack(error),
      );

      if (
        axios.isAxiosError(error) &&
        error.response?.status === HttpStatus.NOT_FOUND
      ) {
        throw new NotFoundException(
          error.response.data?.status_message ||
            this.i18n.t(TranslationKeys.ERROR_PERSON_NOT_FOUND),
        );
      }

      throw new InternalServerErrorException(
        axios.isAxiosError(error) && error.response?.data?.status_message
          ? error.response.data.status_message
          : this.i18n.t(TranslationKeys.ERROR_PERSON_FETCH_FAILED),
      );
    }
  }

  async multiSearch(
    query: MultiSearchQueryDto,
  ): Promise<MultiSearchResponseDto> {
    const language = query.language || Language.ENGLISH;
    const updatedQuery = { ...query, language };

    try {
      const { data } = await this.http.get<TmdbMultiSearchResponseDto>(
        `/search/multi`,
        {
          params: this.prepareQueryParams(updatedQuery),
        },
      );
      return this.tmdbResponseMapperService.mapMultiSearch(data);
    } catch (error) {
      this.logger.error(
        `Error searching for ${query.query}: ${describeError(error)}`,
        errorStack(error),
      );
      throw new InternalServerErrorException(
        axios.isAxiosError(error) && error.response?.data?.status_message
          ? error.response.data.status_message
          : this.i18n.t(TranslationKeys.ERROR_SEARCH_FAILED),
      );
    }
  }

  async searchMovies(query: MovieSearchQueryDto): Promise<MoviesResponseDto> {
    const language = query.language || Language.ENGLISH;
    const updatedQuery = { ...query, language };

    try {
      const { data } = await this.http.get<TMDBMoviesResponseDto>(
        `/search/movie`,
        {
          params: this.prepareQueryParams(updatedQuery),
        },
      );
      return this.tmdbResponseMapperService.mapMoviesResponse(data);
    } catch (error) {
      this.logger.error(
        `Error searching for ${query.query}: ${describeError(error)}`,
        errorStack(error),
      );
      throw new InternalServerErrorException(
        axios.isAxiosError(error) && error.response?.data?.status_message
          ? error.response.data.status_message
          : this.i18n.t(TranslationKeys.ERROR_SEARCH_FAILED),
      );
    }
  }

  async searchTVShows(
    query: TvShowSearchQueryDto,
  ): Promise<PaginatedResponseDto<TvShowResponseDto>> {
    const language = query.language || Language.ENGLISH;
    const updatedQuery = { ...query, language };

    try {
      const { data } = await this.http.get<
        TmdbPaginatedResponseDto<TmdbTvShowResponseDto>
      >(`/search/tv`, {
        params: this.prepareQueryParams(updatedQuery),
      });
      return this.tmdbResponseMapperService.mapTvShows(data);
    } catch (error) {
      this.logger.error(
        `Error searching for ${query.query}: ${describeError(error)}`,
        errorStack(error),
      );
      throw new InternalServerErrorException(
        axios.isAxiosError(error) && error.response?.data?.status_message
          ? error.response.data.status_message
          : this.i18n.t(TranslationKeys.ERROR_SEARCH_FAILED),
      );
    }
  }

  async getMovieRecommendations(
    movieId: number,
    language: Language = Language.ENGLISH,
  ): Promise<MoviesResponseDto> {
    return this.getCached(`movie-recommendations:${movieId}:${language}`, () =>
      this.fetchFromApi<TMDBMoviesResponseDto>(
        `/movie/${movieId}/recommendations`,
        { language },
      ).then((data) => this.tmdbResponseMapperService.mapMoviesResponse(data)),
    );
  }

  async getTVShowRecommendations(
    tvShowId: number,
    language: Language = Language.ENGLISH,
  ): Promise<PaginatedResponseDto<TvShowResponseDto>> {
    return this.getCached(`tv-recommendations:${tvShowId}:${language}`, () =>
      this.fetchFromApi<TmdbPaginatedResponseDto<TmdbTvShowResponseDto>>(
        `/tv/${tvShowId}/recommendations`,
        { language },
      ).then((data) => this.tmdbResponseMapperService.mapTvShows(data)),
    );
  }

  async searchPeople(
    query: string,
    language: Language = Language.ENGLISH,
  ): Promise<PaginatedResponseDto<PersonSearchResultDto>> {
    const data = await this.fetchFromApi<
      TmdbPaginatedResponseDto<TmdbPersonSearchResultDto>
    >('/search/person', { query, language });
    return this.tmdbResponseMapperService.mapPersonSearch(data);
  }

  async searchCompanies(
    query: string,
  ): Promise<PaginatedResponseDto<CompanyDto>> {
    const data = await this.fetchFromApi<
      TmdbPaginatedResponseDto<TmdbCompanyDto>
    >('/search/company', { query });
    return this.tmdbResponseMapperService.mapCompanySearch(data);
  }

  async searchKeywords(
    query: string,
  ): Promise<PaginatedResponseDto<NamedEntityDto>> {
    const data = await this.fetchFromApi<
      TmdbPaginatedResponseDto<TmdbNamedEntityDto>
    >('/search/keyword', { query });
    return {
      page: data.page,
      results: data.results.map(({ id, name }) => ({ id, name })),
      totalPages: data.total_pages,
      totalResults: data.total_results,
    };
  }

  async getPersonCombinedCredits(
    personId: number,
    language: Language = Language.ENGLISH,
  ): Promise<CombinedCreditsResponseDto> {
    return this.getCached(`person-credits:${personId}:${language}`, () =>
      this.fetchFromApi<TmdbCombinedCreditsResponseDto>(
        `/person/${personId}/combined_credits`,
        { language },
      ).then((data) => this.tmdbResponseMapperService.mapCombinedCredits(data)),
    );
  }

  async getCollection(
    collectionId: number,
    language: Language = Language.ENGLISH,
  ): Promise<CollectionDetailsResponseDto> {
    return this.getCached(`collection:${collectionId}:${language}`, () =>
      this.fetchFromApi<TmdbCollectionDetailsResponseDto>(
        `/collection/${collectionId}`,
        { language },
      ).then((data) =>
        this.tmdbResponseMapperService.mapCollectionDetails(data),
      ),
    );
  }

  async getGenres(
    type: MediaType,
    language: Language = Language.ENGLISH,
  ): Promise<NamedEntityDto[]> {
    return this.getCached(`genres:${type}:${language}`, () =>
      this.fetchFromApi<TmdbGenresResponseDto>(`/genre/${type}/list`, {
        language,
      }).then((data) => data.genres),
    );
  }

  async discoverMoviesByFilters(
    filters: DiscoverFiltersDto,
  ): Promise<MoviesResponseDto> {
    const params = this.buildDiscoverParams(MediaType.MOVIE, filters);
    return this.getCached(
      this.generateCacheKey('discover:movie:filters', params),
      () =>
        this.fetchFromApi<TMDBMoviesResponseDto>(
          '/discover/movie',
          params,
        ).then((data) =>
          this.tmdbResponseMapperService.mapMoviesResponse(data),
        ),
      DISCOVER_CACHE_TTL_MS,
    );
  }

  async discoverTVShowsByFilters(
    filters: DiscoverFiltersDto,
  ): Promise<PaginatedResponseDto<TvShowResponseDto>> {
    const params = this.buildDiscoverParams(MediaType.TV, filters);
    return this.getCached(
      this.generateCacheKey('discover:tv:filters', params),
      () =>
        this.fetchFromApi<TmdbPaginatedResponseDto<TmdbTvShowResponseDto>>(
          '/discover/tv',
          params,
        ).then((data) => this.tmdbResponseMapperService.mapTvShows(data)),
      DISCOVER_CACHE_TTL_MS,
    );
  }

  getTopActors(
    credits: CreditsResponseDto,
    limit: number = 7,
  ): Array<CastMemberDto> {
    if (!credits?.cast) return [];

    return credits.cast
      .sort((a, b) => (a.order || 0) - (b.order || 0))
      .slice(0, limit);
  }

  getDirectors(credits: CreditsResponseDto): Array<CrewMemberDto> {
    if (!credits?.crew) return [];

    return credits.crew.filter((person) => person.job === 'Director');
  }

  private buildDiscoverParams(
    type: MediaType,
    filters: DiscoverFiltersDto,
  ): Record<string, string | number | boolean> {
    const dateField =
      type === MediaType.MOVIE ? 'primary_release_date' : 'first_air_date';
    const params: Record<string, string | number | boolean | undefined> = {
      language: filters.language || Language.ENGLISH,
      include_adult: false,
      page: filters.page,
      sort_by:
        DISCOVER_SORT_FIELDS[type][filters.sortBy ?? DiscoverSortBy.POPULARITY],
      with_genres: filters.genreIds?.join(','),
      with_keywords: filters.keywordIds?.join(
        filters.keywordMode === KeywordMatchMode.ALL ? ',' : '|',
      ),
      with_companies: filters.companyIds?.join('|'),
      with_origin_country: filters.originCountry,
      with_original_language: filters.originalLanguage,
      'vote_count.gte': filters.minVoteCount,
      [`${dateField}.gte`]: filters.releaseDateFrom,
      [`${dateField}.lte`]: filters.releaseDateTo,
    };

    if (type === MediaType.MOVIE) {
      params.with_people = filters.personIds?.join(',');
    }

    return Object.fromEntries(
      Object.entries(params).filter(
        (entry): entry is [string, string | number | boolean] =>
          entry[1] !== undefined && entry[1] !== '',
      ),
    );
  }

  private async getCached<T>(
    cacheKey: string,
    load: () => Promise<T>,
    ttl?: number,
  ): Promise<T> {
    const cached = await this.cacheManager.get<T>(cacheKey);
    if (cached) {
      return cached;
    }

    const data = await load();
    await this.cacheManager.set(cacheKey, data, ttl);

    return data;
  }

  private async fetchFromApi<T>(
    path: string,
    params: Record<string, unknown>,
  ): Promise<T> {
    try {
      const { data } = await this.http.get<T>(path, { params });
      return data;
    } catch (error) {
      this.logger.error(
        `Error requesting ${path}: ${describeError(error)}`,
        errorStack(error),
      );
      const statusMessage = axios.isAxiosError(error)
        ? error.response?.data?.status_message
        : undefined;

      if (
        axios.isAxiosError(error) &&
        error.response?.status === HttpStatus.NOT_FOUND
      ) {
        throw new NotFoundException(
          statusMessage ||
            this.i18n.t(TranslationKeys.ERROR_TMDB_REQUEST_FAILED),
        );
      }

      throw new InternalServerErrorException(
        statusMessage || this.i18n.t(TranslationKeys.ERROR_TMDB_REQUEST_FAILED),
      );
    }
  }

  private prepareQueryParams<T extends object>(query: T): Record<string, any> {
    const params: Record<string, any> = {};

    Object.entries(query).forEach(([key, value]) => {
      if (value === undefined || value === null) return;

      const snakeKey = toSnakeCase(key);

      if (Array.isArray(value)) {
        params[snakeKey] = value.join(',');
      } else {
        params[snakeKey] = value;
      }
    });

    return params;
  }

  private generateCacheKey(prefix: string, query: Record<string, any>): string {
    const sortedKeys = Object.keys(query).sort();

    const params = sortedKeys
      .filter((key) => query[key] !== undefined && query[key] !== null)
      .map((key) => `${key}:${query[key]}`)
      .join('|');

    return params ? `${prefix}:${params}` : `${prefix}:default`;
  }
}
