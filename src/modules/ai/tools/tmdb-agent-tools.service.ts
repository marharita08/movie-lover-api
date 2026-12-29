import { Injectable } from '@nestjs/common';
import { tool } from 'langchain';
import * as z from 'zod';

import { MediaType } from 'src/entities';
import { TraceCalls } from 'src/tracing/trace-calls.decorator';

import {
  DiscoverFiltersDto,
  DiscoverSortBy,
  KeywordMatchMode,
  PersonCreditDto,
} from '../../tmdb/dto';
import { TmdbService } from '../../tmdb/tmdb.service';
import {
  TOOL_DISCOVER_MAX_PAGE,
  TOOL_DISCOVER_MIN_NEW_TITLES,
  TOOL_DISCOVER_PAGES_PER_CALL,
  TOOL_LIST_RESULTS_LIMIT,
  TOOL_PERSON_CREDITS_LIMIT,
  TOOL_POPULARITY_SORT_MIN_VOTES_LOCAL,
  TOOL_QUERY_MAX_LENGTH,
  TOOL_RATING_SORT_MIN_VOTES,
  TOOL_RATING_SORT_MIN_VOTES_LOCAL,
  TOOL_RATING_SORT_MIN_VOTES_LOCAL_TV,
  TOOL_SEARCH_RESULTS_LIMIT,
} from '../const/const';
import { toMediaKey } from '../utils/media-key';

import { KnownTitlesFilter } from './known-titles-filter';
import {
  describeMovie,
  describeTvShow,
  MediaSummary,
  summarizeMovie,
  summarizeTvShow,
} from './media-summary';
import { SeenMediaTracker } from './seen-media-tracker';
import { toToolResult } from './tool-result';

const mediaTypeSchema = z.enum([MediaType.MOVIE, MediaType.TV]);
const tmdbIdSchema = z.number().int().positive();
const querySchema = z.string().trim().min(1).max(TOOL_QUERY_MAX_LENGTH);
const yearSchema = z.number().int().min(1870).max(2100);

enum CreditRole {
  CAST = 'cast',
  CREW = 'crew',
  ALL = 'all',
}

const discoverSchema = z.object({
  type: mediaTypeSchema,
  genres: z
    .array(z.string().max(TOOL_QUERY_MAX_LENGTH))
    .max(5)
    .optional()
    .describe('English TMDB genre names, all must match, e.g. ["Drama"]'),
  keywordIds: z
    .array(tmdbIdSchema)
    .max(10)
    .optional()
    .describe('Keyword ids from search_keyword'),
  keywordMode: z
    .enum([KeywordMatchMode.ANY, KeywordMatchMode.ALL])
    .optional()
    .describe('Whether a title must match any (default) or all keywords'),
  personIds: z
    .array(tmdbIdSchema)
    .max(5)
    .optional()
    .describe(
      'Person ids from search_person, all must be involved. Movies only; for TV use person_credits',
    ),
  companyIds: z
    .array(tmdbIdSchema)
    .max(5)
    .optional()
    .describe('Company ids from search_company, any may match'),
  originCountry: z
    .string()
    .length(2)
    .optional()
    .describe('ISO 3166-1 country code, e.g. "UA"'),
  originalLanguage: z
    .string()
    .length(2)
    .optional()
    .describe('ISO 639-1 language code, e.g. "uk"'),
  yearFrom: yearSchema.optional(),
  yearTo: yearSchema.optional(),
  sortBy: z
    .enum([
      DiscoverSortBy.POPULARITY,
      DiscoverSortBy.RATING,
      DiscoverSortBy.RELEASE_DATE,
    ])
    .optional()
    .describe(
      'popularity (default) suits themed, mood or holiday requests; rating keeps only highly rated titles with many votes, use it when the user asks for the best or top rated',
    ),
  minVoteCount: z
    .number()
    .int()
    .min(0)
    .optional()
    .describe(
      `Defaults to ${TOOL_RATING_SORT_MIN_VOTES} for rating sort, or ${TOOL_RATING_SORT_MIN_VOTES_LOCAL} for movies and ${TOOL_RATING_SORT_MIN_VOTES_LOCAL_TV} for TV shows when originCountry or originalLanguage is set; ${TOOL_POPULARITY_SORT_MIN_VOTES_LOCAL} for popularity sort with originCountry or originalLanguage`,
    ),
  includeUnreleased: z
    .boolean()
    .optional()
    .describe('Include titles with a future release date'),
  page: z.number().int().min(1).max(TOOL_DISCOVER_MAX_PAGE).optional(),
});

@Injectable()
@TraceCalls()
export class TmdbAgentToolsService {
  constructor(private readonly tmdbService: TmdbService) {}

  /** Creates the TMDB tools; with `knownTitles`, their results mark or hide titles the user already has. */
  createTools(tracker: SeenMediaTracker, knownTitles?: KnownTitlesFilter) {
    const track = <T extends { type: MediaType; tmdbId: number }>(
      items: T[],
    ): T[] => {
      items.forEach((item) => tracker.add(item.type, item.tmdbId));
      return items;
    };
    const mark = async <T extends { type: MediaType; tmdbId: number }>(
      items: T[],
    ) => track(knownTitles ? await knownTitles.mark(items) : items);
    const hide = async <T extends { type: MediaType; tmdbId: number }>(
      items: T[],
    ) => track(knownTitles ? await knownTitles.hide(items) : items);

    const searchTitle = tool(
      ({ query, type, year }) =>
        toToolResult('search_title', async () => {
          const [movies, tvShows] = await Promise.all([
            type === MediaType.TV
              ? null
              : this.tmdbService.searchMovies({ query, year }),
            type === MediaType.MOVIE
              ? null
              : this.tmdbService.searchTVShows({ query, year }),
          ]);

          return mark([
            ...(movies?.results ?? [])
              .slice(0, TOOL_SEARCH_RESULTS_LIMIT)
              .map(summarizeMovie),
            ...(tvShows?.results ?? [])
              .slice(0, TOOL_SEARCH_RESULTS_LIMIT)
              .map(summarizeTvShow),
          ]);
        }),
      {
        name: 'search_title',
        description:
          "Searches TMDB movies and/or TV shows by title. Use it to get the TMDB id of a title mentioned by the user. inLibrary: true marks titles from the user's lists.",
        schema: z.object({
          query: querySchema,
          type: mediaTypeSchema
            .optional()
            .describe('Omit to search both movies and TV shows'),
          year: yearSchema.optional(),
        }),
      },
    );

    const getSimilar = tool(
      ({ type, tmdbId }) =>
        toToolResult('get_similar', async () => {
          if (type === MediaType.MOVIE) {
            const movies =
              await this.tmdbService.getMovieRecommendations(tmdbId);
            return hide(
              movies.results
                .slice(0, TOOL_LIST_RESULTS_LIMIT)
                .map(summarizeMovie),
            );
          }

          const tvShows =
            await this.tmdbService.getTVShowRecommendations(tmdbId);
          return hide(
            tvShows.results
              .slice(0, TOOL_LIST_RESULTS_LIMIT)
              .map(summarizeTvShow),
          );
        }),
      {
        name: 'get_similar',
        description:
          'Returns TMDB recommendations for a title: titles that audiences of that title also liked. Leaves out titles that cannot be recommended because the user already has them.',
        schema: z.object({ type: mediaTypeSchema, tmdbId: tmdbIdSchema }),
      },
    );

    const getDetails = tool(
      ({ type, tmdbId }) =>
        toToolResult('get_details', async () => {
          tracker.add(type, tmdbId);

          if (type === MediaType.MOVIE) {
            return describeMovie(await this.tmdbService.movieDetails(tmdbId));
          }

          return describeTvShow(
            await this.tmdbService.getTVShowDetails(tmdbId),
          );
        }),
      {
        name: 'get_details',
        description:
          'Returns details of a title: genres, keywords, collection, companies, countries, language, rating, status and overview.',
        schema: z.object({ type: mediaTypeSchema, tmdbId: tmdbIdSchema }),
      },
    );

    const searchPerson = tool(
      ({ query }) =>
        toToolResult('search_person', async () => {
          const people = await this.tmdbService.searchPeople(query);
          return people.results.slice(0, TOOL_SEARCH_RESULTS_LIMIT);
        }),
      {
        name: 'search_person',
        description:
          'Searches TMDB people (actors, directors, writers) by name and returns their ids.',
        schema: z.object({ query: querySchema }),
      },
    );

    const personCredits = tool(
      ({ personId, role }) =>
        toToolResult('person_credits', async () => {
          const credits =
            await this.tmdbService.getPersonCombinedCredits(personId);
          const selected = [
            ...(role === CreditRole.CREW ? [] : credits.cast),
            ...(role === CreditRole.CAST ? [] : credits.crew),
          ];

          return mark(
            this.mergeCredits(selected).slice(0, TOOL_PERSON_CREDITS_LIMIT),
          );
        }),
      {
        name: 'person_credits',
        description:
          "Returns the movies and TV shows a person worked on, most voted first, with their character or job. inLibrary: true marks titles from the user's lists.",
        schema: z.object({
          personId: tmdbIdSchema,
          role: z
            .enum([CreditRole.ALL, CreditRole.CAST, CreditRole.CREW])
            .optional()
            .describe('cast = acting, crew = directing, writing etc.'),
        }),
      },
    );

    const searchKeyword = tool(
      ({ query }) =>
        toToolResult('search_keyword', async () => {
          const keywords = await this.tmdbService.searchKeywords(query);
          return keywords.results.slice(0, TOOL_SEARCH_RESULTS_LIMIT);
        }),
      {
        name: 'search_keyword',
        description:
          'Searches TMDB keywords (themes, moods, settings, e.g. "autumn", "time travel") and returns their ids for discover.',
        schema: z.object({ query: querySchema }),
      },
    );

    const searchCompany = tool(
      ({ query }) =>
        toToolResult('search_company', async () => {
          const companies = await this.tmdbService.searchCompanies(query);
          return companies.results.slice(0, TOOL_SEARCH_RESULTS_LIMIT);
        }),
      {
        name: 'search_company',
        description:
          'Searches TMDB production companies by name and returns their ids for discover.',
        schema: z.object({ query: querySchema }),
      },
    );

    const discover = tool(
      (input) =>
        toToolResult('discover', async () => {
          const filters = await this.buildDiscoverFilters(input);
          if ('error' in filters) {
            return filters;
          }

          return this.discoverNewTitles(input.type, filters, hide);
        }),
      {
        name: 'discover',
        description:
          'Finds movies or TV shows by filters: genres, keywords, people (movies only), companies, origin country, original language, years, sorting and minimum vote count. Excludes unreleased titles unless includeUnreleased is true. Returns results without titles that cannot be recommended because the user already has them, hiddenCount (how many were left out) and nextPage (null when there are no more pages).',
        schema: discoverSchema,
      },
    );

    const getCollection = tool(
      ({ collectionId }) =>
        toToolResult('get_collection', async () => {
          const collection = await this.tmdbService.getCollection(collectionId);
          const parts = collection.parts
            .map(summarizeMovie)
            .sort((a, b) =>
              (a.releaseDate ?? '9999').localeCompare(b.releaseDate ?? '9999'),
            );

          return {
            id: collection.id,
            name: collection.name,
            overview: collection.overview,
            parts: await mark(parts),
          };
        }),
      {
        name: 'get_collection',
        description:
          "Returns a movie collection (franchise) with all its movies in release order. Collection ids come from get_details. inLibrary: true marks titles from the user's lists.",
        schema: z.object({ collectionId: tmdbIdSchema }),
      },
    );

    return [
      searchTitle,
      getSimilar,
      getDetails,
      searchPerson,
      personCredits,
      searchKeyword,
      searchCompany,
      discover,
      getCollection,
    ];
  }

  private mergeCredits(credits: PersonCreditDto[]) {
    const merged = new Map<
      string,
      Omit<PersonCreditDto, 'id' | 'role'> & { tmdbId: number; roles: string[] }
    >();

    for (const credit of credits) {
      const key = `${credit.type}:${credit.id}`;
      const existing = merged.get(key);

      if (existing) {
        if (credit.role && !existing.roles.includes(credit.role)) {
          existing.roles.push(credit.role);
        }
        continue;
      }

      merged.set(key, {
        tmdbId: credit.id,
        type: credit.type,
        title: credit.title,
        releaseDate: credit.releaseDate,
        roles: credit.role ? [credit.role] : [],
        voteAverage: credit.voteAverage,
        voteCount: credit.voteCount,
      });
    }

    return [...merged.values()].sort((a, b) => b.voteCount - a.voteCount);
  }

  /** Reads discover pages until enough titles remain after `hide` or the page limits are reached. */
  private async discoverNewTitles(
    type: MediaType,
    filters: DiscoverFiltersDto,
    hide: (items: MediaSummary[]) => Promise<MediaSummary[]>,
  ) {
    const firstPage = filters.page ?? 1;
    const seen = new Set<string>();
    const results: MediaSummary[] = [];
    let hiddenCount = 0;
    let nextPage: number | null = firstPage;

    while (
      nextPage !== null &&
      nextPage < firstPage + TOOL_DISCOVER_PAGES_PER_CALL &&
      results.length < TOOL_DISCOVER_MIN_NEW_TITLES
    ) {
      const page: number = nextPage;
      const { items, totalPages } = await this.fetchDiscoverPage(type, {
        ...filters,
        page,
      });
      const unique = items.filter((item) => {
        const key = toMediaKey(item.type, item.tmdbId);
        return !seen.has(key) && seen.add(key);
      });
      const visible = await hide(unique);

      results.push(...visible);
      hiddenCount += unique.length - visible.length;
      nextPage =
        page < Math.min(totalPages, TOOL_DISCOVER_MAX_PAGE) ? page + 1 : null;
    }

    return { results, hiddenCount, nextPage };
  }

  private async fetchDiscoverPage(
    type: MediaType,
    filters: DiscoverFiltersDto,
  ): Promise<{ items: MediaSummary[]; totalPages: number }> {
    if (type === MediaType.MOVIE) {
      const movies = await this.tmdbService.discoverMoviesByFilters(filters);
      return {
        items: movies.results.map(summarizeMovie),
        totalPages: movies.totalPages,
      };
    }

    const tvShows = await this.tmdbService.discoverTVShowsByFilters(filters);
    return {
      items: tvShows.results.map(summarizeTvShow),
      totalPages: tvShows.totalPages,
    };
  }

  /** Returns the default vote minimum based on the sort, the media type and local filters, or undefined when there is none. */
  private getDefaultMinVoteCount(
    input: z.infer<typeof discoverSchema>,
  ): number | undefined {
    const { sortBy = DiscoverSortBy.POPULARITY } = input;
    const isLocal = !!input.originCountry || !!input.originalLanguage;

    if (sortBy === DiscoverSortBy.POPULARITY) {
      return isLocal && !input.includeUnreleased
        ? TOOL_POPULARITY_SORT_MIN_VOTES_LOCAL
        : undefined;
    }

    if (sortBy !== DiscoverSortBy.RATING) {
      return undefined;
    }

    if (!isLocal) {
      return TOOL_RATING_SORT_MIN_VOTES;
    }

    return input.type === MediaType.TV
      ? TOOL_RATING_SORT_MIN_VOTES_LOCAL_TV
      : TOOL_RATING_SORT_MIN_VOTES_LOCAL;
  }

  private async buildDiscoverFilters(
    input: z.infer<typeof discoverSchema>,
  ): Promise<DiscoverFiltersDto | { error: string }> {
    if (input.type === MediaType.TV && input.personIds?.length) {
      return {
        error:
          'personIds is supported for movies only. Use person_credits for TV shows.',
      };
    }

    let genreIds: number[] | undefined;
    if (input.genres?.length) {
      const genres = await this.tmdbService.getGenres(input.type);
      const byName = new Map(
        genres.map((genre) => [genre.name.toLowerCase(), genre.id]),
      );
      const unknown = input.genres.filter(
        (name) => !byName.has(name.toLowerCase()),
      );

      if (unknown.length > 0) {
        return {
          error: `Unknown ${input.type} genres: ${unknown.join(', ')}. Available: ${genres.map((genre) => genre.name).join(', ')}`,
        };
      }

      genreIds = input.genres.map((name) => byName.get(name.toLowerCase())!);
    }

    const today = new Date().toISOString().split('T')[0];
    const yearEnd = input.yearTo ? `${input.yearTo}-12-31` : undefined;
    const releaseDateTo = input.includeUnreleased
      ? yearEnd
      : [yearEnd, today].filter((date): date is string => !!date).sort()[0];

    return {
      genreIds,
      keywordIds: input.keywordIds,
      keywordMode: input.keywordMode,
      personIds: input.personIds,
      companyIds: input.companyIds,
      originCountry: input.originCountry?.toUpperCase(),
      originalLanguage: input.originalLanguage?.toLowerCase(),
      releaseDateFrom: input.yearFrom ? `${input.yearFrom}-01-01` : undefined,
      releaseDateTo,
      sortBy: input.sortBy,
      minVoteCount: input.minVoteCount ?? this.getDefaultMinVoteCount(input),
      page: input.page,
    };
  }
}
