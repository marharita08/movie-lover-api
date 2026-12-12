import { Controller, Get } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { lastValueFrom, Observable, of, toArray } from 'rxjs';

import { TraceCalls } from './trace-calls.decorator';
import { traceLog } from './trace-log';

jest.mock('./trace-log', () => ({
  isTraceEnabled: jest.fn(() => process.env.TRACE_CALLS === 'true'),
  traceLog: jest.fn(),
}));

const lines = (): string[] =>
  (traceLog as jest.Mock).mock.calls.map(([, message]) => message as string);

@TraceCalls({ redact: ['login'], skip: ['triple'] })
@Controller('sample')
class SampleController {
  private readonly factor = 2;

  @Get('double')
  double(value: number): number {
    return value * this.factor;
  }

  triple(value: number): number {
    return value * 3;
  }

  async load(id: string): Promise<{ id: string }> {
    return Promise.resolve({ id });
  }

  async fail(): Promise<void> {
    return Promise.reject(new Error('boom'));
  }

  login(password: string): string {
    return `token-${password}`;
  }

  stream(): Observable<number> {
    return of(1, 2, 3);
  }
}

describe('TraceCalls', () => {
  const originalFlag = process.env.TRACE_CALLS;

  beforeEach(() => {
    process.env.TRACE_CALLS = 'true';
    (traceLog as jest.Mock).mockClear();
  });

  afterAll(() => {
    process.env.TRACE_CALLS = originalFlag;
  });

  it('logs arguments and result of a sync method and keeps `this`', () => {
    expect(new SampleController().double(3)).toBe(6);
    expect(lines()[0]).toBe('→ SampleController.double([3])');
    expect(lines()[1]).toMatch(/^← SampleController\.double = 6 \(\d+ms\)$/);
  });

  it('logs the resolved value of an async method', async () => {
    await expect(new SampleController().load('a1')).resolves.toEqual({
      id: 'a1',
    });
    expect(lines()[1]).toMatch(/^← SampleController\.load = \{"id":"a1"\}/);
  });

  it('logs and rethrows a rejection', async () => {
    await expect(new SampleController().fail()).rejects.toThrow('boom');
    expect(lines()[1]).toMatch(/^✗ SampleController\.fail threw "Error: boom"/);
  });

  it('hides arguments and result of redacted methods', () => {
    new SampleController().login('p@ss');
    expect(lines()[0]).toBe('→ SampleController.login(<redacted>)');
    expect(lines()[1]).toMatch(/^← SampleController\.login = <redacted>/);
  });

  it('passes observable events through and logs completion', async () => {
    const events = await lastValueFrom(
      new SampleController().stream().pipe(toArray()),
    );
    expect(events).toEqual([1, 2, 3]);
    expect(lines()[2]).toMatch(
      /^✓ SampleController\.stream stream completed with 3 events/,
    );
  });

  it('keeps Nest route metadata on wrapped methods', () => {
    const method = SampleController.prototype.double;
    expect(Reflect.getMetadata(PATH_METADATA, method)).toBe('double');
    expect(Reflect.getMetadata(METHOD_METADATA, method)).toBeDefined();
    expect(method.name).toBe('double');
    expect(method.length).toBe(1);
  });

  it('does not trace skipped methods', () => {
    expect(new SampleController().triple(2)).toBe(6);
    expect(traceLog).not.toHaveBeenCalled();
  });

  it('does not log when tracing is disabled', () => {
    process.env.TRACE_CALLS = 'false';
    expect(new SampleController().double(2)).toBe(4);
    expect(traceLog).not.toHaveBeenCalled();
  });
});
