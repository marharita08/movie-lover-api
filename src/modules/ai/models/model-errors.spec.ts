import { HttpStatus } from '@nestjs/common';

import {
  DailyQuotaExhaustedError,
  getQuotaResetDelayMs,
  getStatusCode,
  isDailyQuotaError,
  isRetryableError,
} from './model-errors';

const DAILY_MESSAGE =
  'You exceeded your current quota. * Quota exceeded for metric: generate_content_free_tier_requests, limit: 20, model: gemini-2.5-flash-lite, description: Generate content requests per day limit exceeded on Free Tier. Please retry in 22h25m15.486231208s.';

const withStatus = (statusCode: number, message = 'failed', extra = {}) =>
  Object.assign(new Error(message), { statusCode, ...extra });

const wrap = (error: unknown) =>
  new Error(error instanceof Error ? error.message : 'wrapped', {
    cause: error,
  });

describe('getStatusCode', () => {
  it('reads the status of the error itself', () => {
    expect(getStatusCode(withStatus(HttpStatus.FORBIDDEN))).toBe(
      HttpStatus.FORBIDDEN,
    );
  });

  it('finds the status in nested causes', () => {
    expect(
      getStatusCode(wrap(wrap(withStatus(HttpStatus.TOO_MANY_REQUESTS)))),
    ).toBe(HttpStatus.TOO_MANY_REQUESTS);
  });

  it('returns undefined without a status or for non-errors', () => {
    expect(getStatusCode(wrap(new Error('x')))).toBeUndefined();
    expect(getStatusCode('boom')).toBeUndefined();
  });

  it('stops on cause cycles', () => {
    const error = new Error('loop') as Error & { cause?: unknown };
    error.cause = error;

    expect(getStatusCode(error)).toBeUndefined();
  });
});

describe('isRetryableError', () => {
  it.each([
    [HttpStatus.TOO_MANY_REQUESTS, true],
    [HttpStatus.INTERNAL_SERVER_ERROR, true],
    [HttpStatus.SERVICE_UNAVAILABLE, true],
    [HttpStatus.BAD_REQUEST, false],
  ])('treats status %s as retryable: %s', (status, expected) => {
    expect(isRetryableError(wrap(withStatus(status)))).toBe(expected);
  });

  it('does not retry errors without a status', () => {
    expect(isRetryableError(new Error('no status'))).toBe(false);
  });
});

describe('isDailyQuotaError', () => {
  it('recognises the daily quota message in a wrapped 429', () => {
    expect(
      isDailyQuotaError(
        wrap(withStatus(HttpStatus.TOO_MANY_REQUESTS, DAILY_MESSAGE)),
      ),
    ).toBe(true);
  });

  it('recognises a per-day quota id in the error details', () => {
    const error = withStatus(HttpStatus.TOO_MANY_REQUESTS, 'quota', {
      data: {
        error: {
          details: [
            {
              violations: [
                {
                  quotaId: 'GenerateRequestsPerDayPerProjectPerModel-FreeTier',
                },
              ],
            },
          ],
        },
      },
    });

    expect(isDailyQuotaError(error)).toBe(true);
  });

  it('recognises DailyQuotaExhaustedError', () => {
    expect(isDailyQuotaError(new DailyQuotaExhaustedError())).toBe(true);
  });

  it('ignores per-minute limits and other statuses', () => {
    expect(
      isDailyQuotaError(
        withStatus(
          HttpStatus.TOO_MANY_REQUESTS,
          'Generate content requests per minute limit exceeded',
        ),
      ),
    ).toBe(false);
    expect(
      isDailyQuotaError(
        withStatus(HttpStatus.SERVICE_UNAVAILABLE, DAILY_MESSAGE),
      ),
    ).toBe(false);
  });
});

describe('getQuotaResetDelayMs', () => {
  it('parses the retry time from the message', () => {
    expect(
      getQuotaResetDelayMs(
        wrap(withStatus(HttpStatus.TOO_MANY_REQUESTS, DAILY_MESSAGE)),
      ),
    ).toBe(Math.ceil((22 * 3_600 + 25 * 60 + 15.486231208) * 1_000));
  });

  it('parses minutes and seconds alone', () => {
    expect(getQuotaResetDelayMs(new Error('Please retry in 37s.'))).toBe(
      37_000,
    );
    expect(getQuotaResetDelayMs(new Error('Please retry in 2m.'))).toBe(
      120_000,
    );
  });

  it('falls back to the retry delay in the error details', () => {
    const error = withStatus(HttpStatus.TOO_MANY_REQUESTS, 'quota', {
      data: { error: { details: [{ retryDelay: '80715s' }] } },
    });

    expect(getQuotaResetDelayMs(error)).toBe(80_715_000);
  });

  it('returns undefined when the error has no retry time', () => {
    expect(getQuotaResetDelayMs(new Error('quota'))).toBeUndefined();
  });
});
