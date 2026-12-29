import { Logger } from '@nestjs/common';

import {
  QUOTA_BLOCK_DEFAULT_MS,
  RETRIES_PER_MODEL,
  RETRY_BACKOFF_FACTOR,
  RETRY_BASE_DELAY_MS,
  RETRY_MAX_DELAY_MS,
} from '../const/const';

import {
  DailyQuotaExhaustedError,
  getQuotaResetDelayMs,
  isDailyQuotaError,
  isRetryableError,
} from './model-errors';
import { ModelQuotaTracker } from './model-quota-tracker';

export interface ModelOption<M> {
  name: string;
  model: M;
}

const logger = new Logger('ModelFallback');

const MS_PER_MINUTE = 60_000;

/** Waits an exponentially growing, jittered delay before retry number `attempt`. */
export const waitBeforeRetry = (attempt: number): Promise<void> => {
  const baseDelay = Math.min(
    RETRY_BASE_DELAY_MS * RETRY_BACKOFF_FACTOR ** attempt,
    RETRY_MAX_DELAY_MS,
  );
  const delayMs = baseDelay * (0.5 + Math.random() / 2);
  return new Promise((resolve) => setTimeout(resolve, delayMs));
};

/**
 * Runs `run` on each model in order until one succeeds, retrying retryable errors.
 *
 * @param models Models to try, in order.
 * @param run Call to make with a model.
 * @param quota Shared record of models whose daily quota is exhausted; such models are skipped.
 * @param wait Delay before a retry.
 */
export const runWithModelFallback = async <M, T>(
  models: ModelOption<M>[],
  run: (model: M) => Promise<T>,
  quota: ModelQuotaTracker,
  wait: (attempt: number) => Promise<void> = waitBeforeRetry,
): Promise<T> => {
  let lastError: unknown;
  let lastQuotaError: unknown;

  for (const { name, model } of models) {
    if (quota.isBlocked(name)) {
      continue;
    }

    for (let attempt = 0; attempt <= RETRIES_PER_MODEL; attempt++) {
      try {
        return await run(model);
      } catch (error) {
        if (isDailyQuotaError(error)) {
          const delayMs = getQuotaResetDelayMs(error) ?? QUOTA_BLOCK_DEFAULT_MS;
          quota.block(name, delayMs);
          logger.warn(
            `${name} daily quota exhausted, skipping it for ${Math.ceil(delayMs / MS_PER_MINUTE)} min`,
          );
          lastQuotaError = error;
          break;
        }
        lastError = error;
        if (!isRetryableError(error) || attempt === RETRIES_PER_MODEL) {
          break;
        }
        await wait(attempt);
      }
    }
  }

  if (lastError !== undefined) {
    throw lastError instanceof Error
      ? lastError
      : new Error('Model call failed', { cause: lastError });
  }
  throw new DailyQuotaExhaustedError(lastQuotaError);
};
