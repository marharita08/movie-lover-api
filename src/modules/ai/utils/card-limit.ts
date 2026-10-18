import { DEFAULT_CARD_LIMIT, MAX_CARD_LIMIT } from '../const/const';
import { RouterDecisionDto } from '../dto/router-decision.dto';
import {
  ALL_CARDS_LIMIT_RULE,
  DEFAULT_CARD_LIMIT_RULE,
  DEFAULT_LIBRARY_CARD_LIMIT_RULE,
  REQUESTED_CARD_LIMIT_RULE,
} from '../prompts/conversation.prompts';
import { CardSource } from '../tools/media-card-collector';

import { fillTemplate } from './template';

export interface CardLimit {
  limit: number;
  rule: string;
}

/** Resolves the card limit and its prompt rule from the router decision, capped at `MAX_CARD_LIMIT`. */
export const resolveCardLimit = (
  decision: Pick<RouterDecisionDto, 'requestedCount' | 'wantsAll'>,
  source: CardSource,
): CardLimit => {
  if (decision.wantsAll) {
    return {
      limit: MAX_CARD_LIMIT,
      rule: fillTemplate(ALL_CARDS_LIMIT_RULE, {
        LIMIT: String(MAX_CARD_LIMIT),
      }),
    };
  }

  if (decision.requestedCount) {
    const limit = Math.min(decision.requestedCount, MAX_CARD_LIMIT);
    return {
      limit,
      rule: fillTemplate(REQUESTED_CARD_LIMIT_RULE, { LIMIT: String(limit) }),
    };
  }

  return {
    limit: DEFAULT_CARD_LIMIT,
    rule: fillTemplate(
      source === CardSource.LIBRARY
        ? DEFAULT_LIBRARY_CARD_LIMIT_RULE
        : DEFAULT_CARD_LIMIT_RULE,
      { LIMIT: String(DEFAULT_CARD_LIMIT) },
    ),
  };
};
