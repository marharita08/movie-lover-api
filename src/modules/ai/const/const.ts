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
export const AGENT_MODEL_CALL_LIMIT = 8;
export const AGENT_RECURSION_LIMIT = 50;

export enum GeminiModel {
  FLASH = 'gemini-2.5-flash',
  FLASH_LITE = 'gemini-2.5-flash-lite',
}

export const MAX_LIST_NAME_LENGTH = 100;

export const MAX_RECOMMENDATIONS = 7;
export const MAX_RECOMMENDATION_SUBMISSIONS = 2;
export const MAX_REASON_LENGTH = 300;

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
