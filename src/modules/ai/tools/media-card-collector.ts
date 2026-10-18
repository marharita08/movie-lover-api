import { tool } from 'langchain';
import * as z from 'zod';

import { MediaType } from 'src/entities';

import { MAX_CARD_SUBMISSIONS, MAX_REASON_LENGTH } from '../const/const';
import { MediaCardDto } from '../dto/media-card.dto';
import { toMediaKey } from '../utils/media-key';

import { SeenMediaTracker } from './seen-media-tracker';
import { toToolResult } from './tool-result';

export enum CardSource {
  RECOMMENDATIONS = 'recommendations',
  LIBRARY = 'library',
}

export enum RejectionReason {
  NOT_FROM_TOOL_RESULTS = 'not_from_tool_results_of_this_turn',
  ALREADY_IN_LISTS = 'already_in_user_lists',
  NOT_IN_LISTS = 'not_in_user_lists',
  ALREADY_RECOMMENDED = 'already_recommended_earlier',
  DUPLICATE = 'duplicate',
  LIMIT_REACHED = 'card_limit_reached',
}

export interface SubmissionResult {
  accepted: { tmdbId: number; type: MediaType }[];
  rejected: { tmdbId: number; type: MediaType; reason: RejectionReason }[];
  remainingSlots: number;
  remainingSubmissions: number;
}

export interface CardCollectorOptions {
  source: CardSource;
  limit: number;
  includeLibraryTitles: boolean;
  previouslyRecommended: ReadonlySet<string>;
}

export type FindLibraryKeys = (tmdbIds: number[]) => Promise<Set<string>>;

type SubmittedCard = Omit<MediaCardDto, 'inLibrary'>;

export const SUBMIT_RECOMMENDATIONS_TOOL = 'submit_recommendations';
export const SUBMIT_LIBRARY_TITLES_TOOL = 'submit_library_titles';

/** Accepts submitted cards that pass the per-turn id check, the source filters and the card limit. */
export class MediaCardCollector {
  private readonly accepted: MediaCardDto[] = [];
  private submissions = 0;

  constructor(
    private readonly tracker: SeenMediaTracker,
    private readonly options: CardCollectorOptions,
    private readonly findLibraryKeys: FindLibraryKeys,
  ) {}

  get cards(): MediaCardDto[] {
    return [...this.accepted];
  }

  get toolName(): string {
    return this.options.source === CardSource.LIBRARY
      ? SUBMIT_LIBRARY_TITLES_TOOL
      : SUBMIT_RECOMMENDATIONS_TOOL;
  }

  get remainingSubmissions(): number {
    return MAX_CARD_SUBMISSIONS - this.submissions;
  }

  async submit(items: SubmittedCard[]): Promise<SubmissionResult> {
    this.submissions++;

    const libraryKeys = await this.findLibraryKeys(
      items.map((item) => item.tmdbId),
    );
    const acceptedKeys = new Set(
      this.accepted.map((item) => toMediaKey(item.type, item.tmdbId)),
    );
    const accepted: SubmissionResult['accepted'] = [];
    const rejected: SubmissionResult['rejected'] = [];

    for (const item of items) {
      const key = toMediaKey(item.type, item.tmdbId);
      const inLibrary = libraryKeys.has(key);
      const reason = this.getRejectionReason(
        key,
        item,
        inLibrary,
        acceptedKeys,
      );

      if (reason) {
        rejected.push({ tmdbId: item.tmdbId, type: item.type, reason });
        continue;
      }

      acceptedKeys.add(key);
      this.accepted.push({ ...item, inLibrary });
      accepted.push({ tmdbId: item.tmdbId, type: item.type });
    }

    return {
      accepted,
      rejected,
      remainingSlots: this.options.limit - this.accepted.length,
      remainingSubmissions: this.remainingSubmissions,
    };
  }

  createTool() {
    const isLibrary = this.options.source === CardSource.LIBRARY;
    const reasonSchema = z
      .string()
      .trim()
      .min(1)
      .max(MAX_REASON_LENGTH)
      .describe(
        "One sentence in the user's language on why this title fits the request",
      );

    return tool(
      ({ items }) =>
        toToolResult(this.toolName, async () => {
          if (this.remainingSubmissions <= 0) {
            return {
              error: `No submissions left. Finish now without calling ${this.toolName} again.`,
            };
          }

          return this.submit(items);
        }),
      {
        name: this.toolName,
        description: isLibrary
          ? `Submits titles from the user's lists that are shown to the user as cards, in the given order. Every tmdbId must come from a library tool result of the current turn. Max ${this.options.limit} accepted items in total; you may call it again to add more until the limit is reached.`
          : `Submits the final recommendations shown to the user as cards, in the given order. Every tmdbId must come from a tool result of the current turn. ${this.options.includeLibraryTitles ? "Titles from the user's lists are allowed." : "Titles already in the user's lists are rejected."} Titles recommended earlier are rejected. If some items are rejected, you may submit replacements. Max ${this.options.limit} accepted items in total.`,
        schema: z.object({
          items: z
            .array(
              z.object({
                tmdbId: z.number().int().positive(),
                type: z.enum([MediaType.MOVIE, MediaType.TV]),
                reason: isLibrary ? reasonSchema.optional() : reasonSchema,
              }),
            )
            .min(1)
            .max(this.options.limit),
        }),
      },
    );
  }

  private getRejectionReason(
    key: string,
    item: SubmittedCard,
    inLibrary: boolean,
    acceptedKeys: Set<string>,
  ): RejectionReason | null {
    const { source, includeLibraryTitles, previouslyRecommended, limit } =
      this.options;

    if (!this.tracker.has(item.type, item.tmdbId)) {
      return RejectionReason.NOT_FROM_TOOL_RESULTS;
    }
    if (acceptedKeys.has(key)) {
      return RejectionReason.DUPLICATE;
    }
    if (source === CardSource.LIBRARY && !inLibrary) {
      return RejectionReason.NOT_IN_LISTS;
    }
    if (
      source === CardSource.RECOMMENDATIONS &&
      inLibrary &&
      !includeLibraryTitles
    ) {
      return RejectionReason.ALREADY_IN_LISTS;
    }
    if (
      source === CardSource.RECOMMENDATIONS &&
      previouslyRecommended.has(key)
    ) {
      return RejectionReason.ALREADY_RECOMMENDED;
    }
    if (acceptedKeys.size >= limit) {
      return RejectionReason.LIMIT_REACHED;
    }
    return null;
  }
}
