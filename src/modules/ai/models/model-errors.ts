import { HttpStatus } from '@nestjs/common';

import { RETRYABLE_STATUSES } from '../const/const';

const DAILY_QUOTA_MESSAGE_PATTERN = /requests per day/i;
const DAILY_QUOTA_ID_PATTERN = /PerDay/;
const RETRY_IN_PATTERN = /retry in (?:(\d+)h)?(?:(\d+)m)?(?:([\d.]+)s)?/i;
const RETRY_DELAY_SECONDS_PATTERN = /^([\d.]+)s$/;
const MS_PER_SECOND = 1_000;
const SECONDS_PER_MINUTE = 60;
const SECONDS_PER_HOUR = 3_600;

/** Thrown when every model in a list is skipped or fails because of its daily quota. */
export class DailyQuotaExhaustedError extends Error {
  override readonly name = 'DailyQuotaExhaustedError';

  constructor(cause?: unknown) {
    super('Daily quota is exhausted for every model', { cause });
  }
}

/** Yields `error` followed by every error nested in its `cause` chain. */
function* errorChain(error: unknown): Generator<unknown> {
  const seen = new Set<unknown>();
  let current = error;

  while (current && !seen.has(current)) {
    seen.add(current);
    yield current;
    current =
      typeof current === 'object' && 'cause' in current
        ? current.cause
        : undefined;
  }
}

const getOwnStatusCode = (error: unknown): number | undefined =>
  error &&
  typeof error === 'object' &&
  'statusCode' in error &&
  typeof error.statusCode === 'number'
    ? error.statusCode
    : undefined;

const getErrorDetails = (error: unknown): unknown[] => {
  if (!error || typeof error !== 'object' || !('data' in error)) {
    return [];
  }
  const { data } = error as { data?: { error?: { details?: unknown } } };
  const details = data?.error?.details;
  return Array.isArray(details) ? details : [];
};

const hasDailyQuotaId = (error: unknown): boolean =>
  getErrorDetails(error).some((detail) => {
    const violations = (detail as { violations?: unknown })?.violations;
    return (
      Array.isArray(violations) &&
      violations.some((violation) => {
        const quotaId = (violation as { quotaId?: unknown })?.quotaId;
        return (
          typeof quotaId === 'string' && DAILY_QUOTA_ID_PATTERN.test(quotaId)
        );
      })
    );
  });

/** Returns the first HTTP status code found on `error` or its causes. */
export const getStatusCode = (error: unknown): number | undefined => {
  for (const item of errorChain(error)) {
    const status = getOwnStatusCode(item);
    if (status !== undefined) {
      return status;
    }
  }
  return undefined;
};

/** Returns whether `error` or its causes carry a retryable HTTP status. */
export const isRetryableError = (error: unknown): boolean => {
  const status = getStatusCode(error);
  return status !== undefined && RETRYABLE_STATUSES.has(status);
};

/** Returns whether `error` or its causes report an exhausted daily request quota. */
export const isDailyQuotaError = (error: unknown): boolean => {
  for (const item of errorChain(error)) {
    if (item instanceof DailyQuotaExhaustedError) {
      return true;
    }
    if (getOwnStatusCode(item) !== HttpStatus.TOO_MANY_REQUESTS) {
      continue;
    }
    const message = item instanceof Error ? item.message : '';
    if (DAILY_QUOTA_MESSAGE_PATTERN.test(message) || hasDailyQuotaId(item)) {
      return true;
    }
  }
  return false;
};

const parseRetryIn = (message: string): number | undefined => {
  const match = RETRY_IN_PATTERN.exec(message);
  if (!match || !match.slice(1).some(Boolean)) {
    return undefined;
  }
  const [, hours, minutes, seconds] = match;
  const totalSeconds =
    Number(hours ?? 0) * SECONDS_PER_HOUR +
    Number(minutes ?? 0) * SECONDS_PER_MINUTE +
    Number(seconds ?? 0);
  return Math.ceil(totalSeconds * MS_PER_SECOND);
};

const parseRetryInfo = (error: unknown): number | undefined => {
  for (const detail of getErrorDetails(error)) {
    const retryDelay = (detail as { retryDelay?: unknown })?.retryDelay;
    const match =
      typeof retryDelay === 'string'
        ? RETRY_DELAY_SECONDS_PATTERN.exec(retryDelay)
        : null;
    if (match) {
      return Math.ceil(Number(match[1]) * MS_PER_SECOND);
    }
  }
  return undefined;
};

/** Returns how long until the quota reported by `error` resets, if the error says so. */
export const getQuotaResetDelayMs = (error: unknown): number | undefined => {
  for (const item of errorChain(error)) {
    const delay =
      parseRetryIn(item instanceof Error ? item.message : '') ??
      parseRetryInfo(item);
    if (delay !== undefined) {
      return delay;
    }
  }
  return undefined;
};

/** Thrown when a model sends no response within the per-call time limit. */
export class ModelCallTimeoutError extends Error {
  override readonly name = 'TimeoutError';

  constructor(modelName: string, timeoutMs: number) {
    super(`${modelName} sent no response within ${timeoutMs} ms`);
  }
}
