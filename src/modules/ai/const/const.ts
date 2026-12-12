import { HttpStatus } from '@nestjs/common';

export const RETRIES_PER_MODEL = 2;
export const RETRY_BASE_DELAY_MS = 1_000;
export const RETRY_MAX_DELAY_MS = 15_000;
export const RETRY_BACKOFF_FACTOR = 2;

export const RETRYABLE_STATUSES = new Set([
  HttpStatus.TOO_MANY_REQUESTS,
  HttpStatus.INTERNAL_SERVER_ERROR,
  HttpStatus.SERVICE_UNAVAILABLE,
]);

export const AGENT_DEADLINE_MS = 120_000;
export const AGENT_MODEL_CALL_LIMIT = 10;
export const CHAT_AGENT_MODEL_CALL_LIMIT = 4;
export const AGENT_TOOL_CALL_LIMIT = 30;
export const AGENT_RECURSION_LIMIT = 50;
export const TEXT_DEADLINE_MS = 60_000;
export const SUMMARY_DEADLINE_MS = 60_000;

export enum GeminiModel {
  FLASH = 'gemini-2.5-flash',
  FLASH_LITE = 'gemini-2.5-flash-lite',
}

export const AGENT_THINKING_BUDGET = -1;
export const AGENT_FALLBACK_THINKING_BUDGET = 1024;

export enum ChatIntent {
  CHAT = 'chat',
  LIBRARY_QUERY = 'library_query',
  RECOMMEND = 'recommend',
}

export const MAX_LIST_NAME_LENGTH = 100;

export const DEFAULT_CARD_LIMIT = 7;
export const MAX_CARD_LIMIT = 50;
export const MAX_CARD_SUBMISSIONS = 3;
export const MAX_REASON_LENGTH = 300;

export const ROUTER_HISTORY_MESSAGES = 4;
export const TRACE_ENTRY_MAX_LENGTH = 4_000;

export const HISTORY_WINDOW = 10;
export const SUMMARY_BATCH_SIZE = 6;
export const MAX_UNSUMMARIZED_MESSAGES = 40;
export const SUMMARY_MAX_WORDS = 150;

export const TOOL_SEARCH_RESULTS_LIMIT = 10;
export const TOOL_LIST_RESULTS_LIMIT = 20;
export const TOOL_PERSON_CREDITS_LIMIT = 40;
export const TOOL_KEYWORDS_LIMIT = 20;
export const TOOL_COMPANIES_LIMIT = 5;
export const TOOL_OVERVIEW_MAX_LENGTH = 200;
export const TOOL_DETAILS_OVERVIEW_MAX_LENGTH = 600;
export const TOOL_DISCOVER_MAX_PAGE = 5;
export const TOOL_RATING_SORT_MIN_VOTES = 200;
export const TOOL_QUERY_MAX_LENGTH = 255;

export const TASTE_PROFILE_DEADLINE_MS = 60_000;
export const TASTE_PROFILE_MAX_WORDS = 150;

export const TASTE_DIGEST_LIMITS = {
  titles: 10,
  genres: 6,
  keywords: 12,
  directors: 5,
};
