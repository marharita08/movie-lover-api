import { tool } from 'langchain';
import * as z from 'zod';

import { MediaType } from 'src/entities';

import {
  MAX_REASON_LENGTH,
  MAX_RECOMMENDATION_SUBMISSIONS,
  MAX_RECOMMENDATIONS,
} from '../const/const';
import { RecommendationItemDto } from '../dto/recommendation-item.dto';
import { toMediaKey } from '../utils/media-key';

import { SeenMediaTracker } from './seen-media-tracker';
import { toToolResult } from './tool-result';

export enum RejectionReason {
  NOT_FROM_TOOL_RESULTS = 'not_from_tool_results_of_this_turn',
  ALREADY_IN_LISTS = 'already_in_user_lists',
  ALREADY_RECOMMENDED = 'already_recommended_earlier',
  DUPLICATE = 'duplicate',
  LIMIT_REACHED = 'recommendation_limit_reached',
}

export interface SubmissionResult {
  accepted: { tmdbId: number; type: MediaType }[];
  rejected: { tmdbId: number; type: MediaType; reason: RejectionReason }[];
  remainingSubmissions: number;
}

export type FindLibraryKeys = (tmdbIds: number[]) => Promise<Set<string>>;

/** Accepts submitted recommendations that pass the per-turn id check and the server-side filters. */
export class RecommendationCollector {
  private readonly accepted: RecommendationItemDto[] = [];
  private submissions = 0;

  constructor(
    private readonly tracker: SeenMediaTracker,
    private readonly previouslyRecommended: ReadonlySet<string>,
    private readonly findLibraryKeys: FindLibraryKeys,
  ) {}

  get recommendations(): RecommendationItemDto[] {
    return [...this.accepted];
  }

  get remainingSubmissions(): number {
    return MAX_RECOMMENDATION_SUBMISSIONS - this.submissions;
  }

  async submit(items: RecommendationItemDto[]): Promise<SubmissionResult> {
    this.submissions++;

    const libraryKeys = await this.findLibraryKeys(
      items.map((item) => item.tmdbId),
    );
    const acceptedKeys = new Set(
      this.accepted.map((item) => toMediaKey(item.type, item.tmdbId)),
    );
    const result: SubmissionResult = {
      accepted: [],
      rejected: [],
      remainingSubmissions: this.remainingSubmissions,
    };

    for (const item of items) {
      const key = toMediaKey(item.type, item.tmdbId);
      const reason = this.getRejectionReason(
        key,
        item,
        libraryKeys,
        acceptedKeys,
      );

      if (reason) {
        result.rejected.push({ tmdbId: item.tmdbId, type: item.type, reason });
        continue;
      }

      acceptedKeys.add(key);
      this.accepted.push(item);
      result.accepted.push({ tmdbId: item.tmdbId, type: item.type });
    }

    return result;
  }

  createTool() {
    return tool(
      ({ items }) =>
        toToolResult('submit_recommendations', async () => {
          if (this.remainingSubmissions <= 0) {
            return {
              error:
                'No submissions left. Reply to the user now without calling submit_recommendations again.',
            };
          }

          return this.submit(items);
        }),
      {
        name: 'submit_recommendations',
        description: `Submits the final recommendations shown to the user as cards. Every tmdbId must come from a tool result of the current turn. Titles already in the user's lists or recommended earlier are rejected. If some items are rejected and remainingSubmissions > 0, you may submit replacements once. Max ${MAX_RECOMMENDATIONS} accepted items in total.`,
        schema: z.object({
          items: z
            .array(
              z.object({
                tmdbId: z.number().int().positive(),
                type: z.enum([MediaType.MOVIE, MediaType.TV]),
                reason: z
                  .string()
                  .trim()
                  .min(1)
                  .max(MAX_REASON_LENGTH)
                  .describe(
                    "One sentence in the user's language on why this title fits the request",
                  ),
              }),
            )
            .min(1)
            .max(MAX_RECOMMENDATIONS),
        }),
      },
    );
  }

  private getRejectionReason(
    key: string,
    item: RecommendationItemDto,
    libraryKeys: Set<string>,
    acceptedKeys: Set<string>,
  ): RejectionReason | null {
    if (!this.tracker.has(item.type, item.tmdbId)) {
      return RejectionReason.NOT_FROM_TOOL_RESULTS;
    }
    if (acceptedKeys.has(key)) {
      return RejectionReason.DUPLICATE;
    }
    if (libraryKeys.has(key)) {
      return RejectionReason.ALREADY_IN_LISTS;
    }
    if (this.previouslyRecommended.has(key)) {
      return RejectionReason.ALREADY_RECOMMENDED;
    }
    if (acceptedKeys.size >= MAX_RECOMMENDATIONS) {
      return RejectionReason.LIMIT_REACHED;
    }
    return null;
  }
}
