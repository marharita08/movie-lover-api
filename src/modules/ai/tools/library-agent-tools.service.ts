import { Injectable } from '@nestjs/common';
import { tool } from 'langchain';
import * as z from 'zod';

import { MAX_LIMIT } from 'src/const/max-limit';
import { MediaType } from 'src/entities';
import { TraceCalls } from 'src/tracing/trace-calls.decorator';

import { LibrarySortField, SortOrder } from '../../list/dto';
import { LibraryToolsService } from '../../list/library-tools.service';
import { TOOL_QUERY_MAX_LENGTH } from '../const/const';

import { SeenMediaTracker } from './seen-media-tracker';
import { toToolResult } from './tool-result';

const textFilterSchema = z.string().trim().min(1).max(TOOL_QUERY_MAX_LENGTH);
const ratingSchema = z.number().int().min(1).max(10);

@Injectable()
@TraceCalls()
export class LibraryAgentToolsService {
  constructor(private readonly libraryToolsService: LibraryToolsService) {}

  createTools(userId: string, tracker: SeenMediaTracker) {
    const getLibraryProfile = tool(
      () =>
        toToolResult('get_library_profile', async () => {
          const profile =
            await this.libraryToolsService.getLibraryProfile(userId);
          [
            ...profile.topRated,
            ...profile.lowestRated,
            ...profile.recentlyRated,
          ].forEach((title) => tracker.add(title.type, title.tmdbId));
          return profile;
        }),
      {
        name: 'get_library_profile',
        description:
          "Returns aggregates over all of the user's lists: rating summary, per-list breakdown, average user rating and count per genre, director, actor, country, decade, language and keyword, plus top-rated, lowest-rated and recently rated titles.",
        schema: z.object({}),
      },
    );

    const queryLibrary = tool(
      (filters) =>
        toToolResult('query_library', async () => {
          const result = await this.libraryToolsService.queryLibrary(
            userId,
            filters,
          );
          result.results.forEach((item) => tracker.add(item.type, item.tmdbId));
          return result;
        }),
      {
        name: 'query_library',
        description:
          "Returns titles from the user's lists matching the filters, with totalResults and nextOffset (null on the last page). Each title includes the names of the lists it belongs to and the user's rating, if any.",
        schema: z.object({
          list: textFilterSchema.optional().describe('Exact list name'),
          genre: textFilterSchema.optional(),
          person: textFilterSchema
            .optional()
            .describe('Exact actor or director name'),
          company: textFilterSchema
            .optional()
            .describe(
              'Words of a production company name, case-insensitive: "Marvel" matches "Marvel Studios" and "Marvel Entertainment". Use it for studio or franchise questions (Marvel, DC, Pixar, Disney).',
            ),
          keyword: textFilterSchema
            .optional()
            .describe(
              'Words of a TMDB keyword, case-insensitive: "mcu" for Marvel Cinematic Universe titles only, "time travel".',
            ),
          country: z
            .string()
            .length(2)
            .optional()
            .describe('ISO 3166-1 production country code, e.g. "UA"'),
          collection: textFilterSchema
            .optional()
            .describe('Part of a collection name, e.g. "Avengers"'),
          minRating: ratingSchema.optional(),
          maxRating: ratingSchema.optional(),
          yearFrom: z.number().int().positive().optional(),
          yearTo: z.number().int().positive().optional(),
          type: z.enum([MediaType.MOVIE, MediaType.TV]).optional(),
          sortBy: z
            .enum([
              LibrarySortField.USER_RATING,
              LibrarySortField.DATE_RATED,
              LibrarySortField.YEAR,
              LibrarySortField.TITLE,
              LibrarySortField.IMDB_RATING,
            ])
            .optional(),
          sortOrder: z.enum([SortOrder.ASC, SortOrder.DESC]).optional(),
          limit: z.number().int().min(1).max(MAX_LIMIT).optional(),
          offset: z
            .number()
            .int()
            .min(0)
            .optional()
            .describe(
              'Number of matching titles to skip; pass nextOffset from the previous result to get the next page',
            ),
        }),
      },
    );

    const checkInLibrary = tool(
      ({ tmdbIds }) =>
        toToolResult('check_in_library', async () => {
          const items = await this.libraryToolsService.checkInLibrary(userId, {
            tmdbIds,
          });
          items.forEach((item) => tracker.add(item.type, item.tmdbId));
          const foundIds = new Set(items.map((item) => item.tmdbId));
          return {
            inLibrary: items,
            notInLibrary: tmdbIds.filter((tmdbId) => !foundIds.has(tmdbId)),
          };
        }),
      {
        name: 'check_in_library',
        description:
          "Splits the given TMDB ids into inLibrary (items in the user's lists, with list names and the user's rating) and notInLibrary (ids not in any list).",
        schema: z.object({
          tmdbIds: z.array(z.number().int().positive()).min(1).max(MAX_LIMIT),
        }),
      },
    );

    return [getLibraryProfile, queryLibrary, checkInLibrary];
  }
}
