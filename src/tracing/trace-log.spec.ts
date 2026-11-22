import { isTraceEnabled, runWithoutTracing } from './trace-log';

describe('runWithoutTracing', () => {
  const originalFlag = process.env.TRACE_CALLS;

  beforeEach(() => {
    process.env.TRACE_CALLS = 'true';
  });

  afterAll(() => {
    process.env.TRACE_CALLS = originalFlag;
  });

  it('disables tracing inside the callback, also after an await', async () => {
    const seen = await runWithoutTracing(async () => {
      const before = isTraceEnabled();
      await new Promise((resolve) => setTimeout(resolve, 1));
      return [before, isTraceEnabled()];
    });

    expect(seen).toEqual([false, false]);
  });

  it('keeps tracing enabled outside the callback', () => {
    runWithoutTracing(() => undefined);

    expect(isTraceEnabled()).toBe(true);
  });
});
