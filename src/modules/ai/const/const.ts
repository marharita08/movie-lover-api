import { HttpStatus } from '@nestjs/common';

export const RETRIES_PER_MODEL = 2;
export const FLASH_RETRIES = 1;
export const RETRY_BASE_DELAY_MS = 1_000;
export const RETRY_MAX_DELAY_MS = 15_000;
export const RETRY_BACKOFF_FACTOR = 2;

export const RETRYABLE_STATUSES = new Set([
  HttpStatus.TOO_MANY_REQUESTS,
  HttpStatus.INTERNAL_SERVER_ERROR,
  HttpStatus.SERVICE_UNAVAILABLE,
]);

export const AGENT_DEADLINE_MS = 300_000;
export const AGENT_FINAL_STEP_AFTER_MS = 240_000;
export const AGENT_CALL_TIMEOUT_MS: number = 45_000;
export const AGENT_MODEL_CALL_LIMIT = 10;
export const CHAT_AGENT_MODEL_CALL_LIMIT = 4;
export const AGENT_TOOL_CALL_LIMIT = 30;
export const AGENT_RECURSION_LIMIT = 50;
export const TEXT_DEADLINE_MS = 60_000;
export const TEXT_FIRST_CHUNK_TIMEOUT_MS: number = 15_000;
export const COMPLETE_FINISH_REASON = 'STOP';
export const PRECISE_CALL_TIMEOUT_MS: number = 15_000;

export enum GeminiModel {
  FLASH_LITE_3_5 = 'gemini-3.5-flash-lite',
  FLASH_LITE_3_1 = 'gemini-3.1-flash-lite',
  FLASH_3_8 = 'gemini-3.8-flash',
  HYDROGEN_4 = 'gemini-4-hydrogen',
  FLASH_3_6 = 'gemini-3.6-flash',
  FLASH_3 = 'gemini-3-flash-preview',
  GEMMA_4_31B = 'gemma-4-31b-it',
}

export const AGENT_FLASH_MODELS = [
  GeminiModel.FLASH_3,
  GeminiModel.FLASH_3_8,
  GeminiModel.FLASH_3_6,
  GeminiModel.HYDROGEN_4,
];

export const AGENT_LITE_MODELS = [
  GeminiModel.FLASH_LITE_3_5,
  GeminiModel.FLASH_LITE_3_1,
];

export const TEXT_MODELS = [
  GeminiModel.FLASH_LITE_3_1,
  GeminiModel.FLASH_LITE_3_5,
  GeminiModel.GEMMA_4_31B,
];

export const AGENT_THINKING_LEVEL = 'medium';

export const QUOTA_BLOCK_DEFAULT_MS = 60 * 60 * 1_000;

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
export const TOOL_RATING_SORT_MIN_VOTES_LOCAL = 50;
export const TOOL_RATING_SORT_MIN_VOTES_LOCAL_TV = 10;
export const TOOL_POPULARITY_SORT_MIN_VOTES_LOCAL = 10;
export const TOOL_DISCOVER_MIN_NEW_TITLES = 15;
export const TOOL_DISCOVER_PAGES_PER_CALL = 3;
export const TOOL_QUERY_MAX_LENGTH = 255;
export const TASTE_PROFILE_MAX_WORDS = 150;

export const TASTE_DATA_LIMITS = {
  titles: 10,
  genres: 30,
  keywords: 100,
  directors: 30,
};

export const TASTE_DIGEST_SECTIONS = {
  genres: { limit: 6, minRated: 3 },
  keywords: { limit: 12, minRated: 3 },
  directors: { limit: 5, minRated: 2 },
};

export const THEME_VALUES_LIMIT = 5;
export const THEME_MIN_TITLES = 5;
export const THEME_KEYWORD_MIN_TITLES = 2;
export const THEME_ANCHOR_MIN_RATING = 7;
export const THEME_ANCHORS_LIMIT = 6;
export const THEME_CANDIDATES_CHECK_LIMIT = 60;
export const THEME_CANDIDATES_LIMIT = 15;

export const THEME_DIGEST_LIMITS = {
  genres: 10,
  keywords: 15,
  rated: 10,
  unrated: 20,
};

export const TASTE_DIGEST_IGNORED_KEYWORDS = new Set([
  'aftercreditsstinger',
  'duringcreditsstinger',
]);
