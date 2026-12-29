import { HttpStatus } from '@nestjs/common';

import { QUOTA_BLOCK_DEFAULT_MS, RETRIES_PER_MODEL } from '../const/const';

import { DailyQuotaExhaustedError } from './model-errors';
import { ModelOption, runWithModelFallback } from './model-fallback';
import { ModelQuotaTracker } from './model-quota-tracker';

const withStatus = (statusCode: number, message = 'failed') =>
  Object.assign(new Error(message), { statusCode });

const dailyQuota = (retry = '') =>
  withStatus(
    HttpStatus.TOO_MANY_REQUESTS,
    `Generate content requests per day limit exceeded.${retry}`,
  );

const MODELS: ModelOption<string>[] = [
  { name: 'first', model: 'first' },
  { name: 'second', model: 'second' },
  { name: 'third', model: 'third' },
];

describe('runWithModelFallback', () => {
  let quota: ModelQuotaTracker;
  const wait = jest.fn(() => Promise.resolve());

  beforeEach(() => {
    quota = new ModelQuotaTracker();
    wait.mockClear();
  });

  afterEach(() => jest.useRealTimers());

  it('returns the first successful result', async () => {
    const run = jest.fn((model: string) => Promise.resolve(`${model} ok`));

    await expect(
      runWithModelFallback(MODELS, run, quota, { wait }),
    ).resolves.toBe('first ok');
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('retries retryable errors on the same model before moving on', async () => {
    const run = jest.fn((model: string) =>
      model === 'first'
        ? Promise.reject(withStatus(HttpStatus.SERVICE_UNAVAILABLE))
        : Promise.resolve(`${model} ok`),
    );

    await expect(
      runWithModelFallback(MODELS, run, quota, { wait }),
    ).resolves.toBe('second ok');
    expect(run.mock.calls.filter(([model]) => model === 'first')).toHaveLength(
      RETRIES_PER_MODEL + 1,
    );
    expect(wait).toHaveBeenCalledTimes(RETRIES_PER_MODEL);
  });

  it('moves to the next model at once on non-retryable errors', async () => {
    const run = jest.fn((model: string) =>
      model === 'first'
        ? Promise.reject(withStatus(HttpStatus.BAD_REQUEST))
        : Promise.resolve(`${model} ok`),
    );

    await expect(
      runWithModelFallback(MODELS, run, quota, { wait }),
    ).resolves.toBe('second ok');
    expect(run).toHaveBeenCalledTimes(2);
    expect(wait).not.toHaveBeenCalled();
  });

  it('skips a model with exhausted daily quota without retries and in later calls', async () => {
    const run = jest.fn((model: string) =>
      model === 'first'
        ? Promise.reject(dailyQuota(' Please retry in 1h.'))
        : Promise.resolve(`${model} ok`),
    );

    await runWithModelFallback(MODELS, run, quota, { wait });
    await runWithModelFallback(MODELS, run, quota, { wait });

    expect(run.mock.calls.map(([model]) => model)).toEqual([
      'first',
      'second',
      'second',
    ]);
    expect(wait).not.toHaveBeenCalled();
    expect(quota.isBlocked('first')).toBe(true);
  });

  it('uses the model again once its quota resets', async () => {
    jest.useFakeTimers({ now: 0 });
    const run = jest
      .fn<Promise<string>, [string]>()
      .mockRejectedValueOnce(dailyQuota(' Please retry in 10s.'))
      .mockResolvedValue('ok');

    await runWithModelFallback(MODELS, run, quota, { wait });
    jest.setSystemTime(10_001);
    await runWithModelFallback(MODELS, run, quota, { wait });

    expect(run.mock.calls.map(([model]) => model)).toEqual([
      'first',
      'second',
      'first',
    ]);
  });

  it('blocks for the default time when the error has no retry time', async () => {
    jest.useFakeTimers({ now: 0 });
    const run = jest
      .fn<Promise<string>, [string]>()
      .mockRejectedValueOnce(dailyQuota())
      .mockResolvedValue('ok');

    await runWithModelFallback(MODELS, run, quota, { wait });

    expect(quota.isBlocked('first', QUOTA_BLOCK_DEFAULT_MS - 1)).toBe(true);
    expect(quota.isBlocked('first', QUOTA_BLOCK_DEFAULT_MS)).toBe(false);
  });

  it('throws DailyQuotaExhaustedError when every model is out of daily quota', async () => {
    const run = jest.fn(() => Promise.reject(dailyQuota()));

    await expect(
      runWithModelFallback(MODELS, run, quota, { wait }),
    ).rejects.toBeInstanceOf(DailyQuotaExhaustedError);
    await expect(
      runWithModelFallback(MODELS, run, quota, { wait }),
    ).rejects.toBeInstanceOf(DailyQuotaExhaustedError);
    expect(run).toHaveBeenCalledTimes(MODELS.length);
  });

  it('throws the last other error when some models failed for another reason', async () => {
    const overloaded = withStatus(HttpStatus.SERVICE_UNAVAILABLE, 'overloaded');
    const run = jest.fn((model: string) =>
      model === 'first'
        ? Promise.reject(overloaded)
        : Promise.reject(dailyQuota()),
    );

    await expect(
      runWithModelFallback(MODELS, run, quota, { wait }),
    ).rejects.toBe(overloaded);
  });

  it('stops trying other models once the run is aborted', async () => {
    const controller = new AbortController();
    const run = jest.fn((model: string) => {
      if (model === 'first') {
        controller.abort(new Error('run cancelled'));
      }
      return Promise.reject(withStatus(HttpStatus.SERVICE_UNAVAILABLE));
    });

    await expect(
      runWithModelFallback(MODELS, run, quota, {
        wait,
        signal: controller.signal,
      }),
    ).rejects.toThrow('run cancelled');
    expect(run).toHaveBeenCalledTimes(1);
    expect(wait).not.toHaveBeenCalled();
  });

  it('does not start when the run is already aborted', async () => {
    const run = jest.fn(() => Promise.resolve('ok'));

    await expect(
      runWithModelFallback(MODELS, run, quota, {
        wait,
        signal: AbortSignal.abort(new Error('run cancelled')),
      }),
    ).rejects.toThrow('run cancelled');
    expect(run).not.toHaveBeenCalled();
  });

  it('uses the retry count set on each model', async () => {
    const models: ModelOption<string>[] = [
      { name: 'flash', model: 'flash', retries: 1 },
      { name: 'lite', model: 'lite' },
    ];
    const run = jest.fn((_model: string) =>
      Promise.reject(withStatus(HttpStatus.SERVICE_UNAVAILABLE)),
    );

    await expect(
      runWithModelFallback(models, run, quota, { wait }),
    ).rejects.toThrow();
    expect(run.mock.calls.map(([model]) => model)).toEqual([
      'flash',
      'flash',
      ...Array<string>(RETRIES_PER_MODEL + 1).fill('lite'),
    ]);
  });
});
