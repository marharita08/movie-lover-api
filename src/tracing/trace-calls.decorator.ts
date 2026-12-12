import { isObservable, Observable } from 'rxjs';

import { safeSerialize } from './safe-serialize';
import { isTraceEnabled, traceLog } from './trace-log';

const TRACE_CONTEXT = 'Trace';
const REDACTED = '<redacted>';

type AnyMethod = (...args: unknown[]) => unknown;

export interface TraceCallsOptions {
  /** Method names whose arguments and results are not logged, or `'all'` for every method. */
  redact?: readonly string[] | 'all';
  /** Method names that are not traced at all. */
  skip?: readonly string[];
}

const elapsed = (startedAt: number): string =>
  `${Math.round(performance.now() - startedAt)}ms`;

const isPromiseLike = (value: unknown): value is PromiseLike<unknown> =>
  typeof (value as PromiseLike<unknown> | null)?.then === 'function';

const copyMetadata = (source: AnyMethod, target: AnyMethod): void => {
  for (const key of Reflect.getOwnMetadataKeys(source)) {
    Reflect.defineMetadata(key, Reflect.getOwnMetadata(key, source), target);
  }
  Object.defineProperty(target, 'name', { value: source.name });
  Object.defineProperty(target, 'length', { value: source.length });
};

const traceObservable = (
  source: Observable<unknown>,
  label: string,
  startedAt: number,
): Observable<unknown> =>
  new Observable((subscriber) => {
    let events = 0;
    let finished = false;

    const subscription = source.subscribe({
      next: (value) => {
        events++;
        subscriber.next(value);
      },
      error: (error: unknown) => {
        finished = true;
        traceLog(
          TRACE_CONTEXT,
          `✗ ${label} stream failed after ${events} events: ${safeSerialize(error)} (${elapsed(startedAt)})`,
        );
        subscriber.error(error);
      },
      complete: () => {
        finished = true;
        traceLog(
          TRACE_CONTEXT,
          `✓ ${label} stream completed with ${events} events (${elapsed(startedAt)})`,
        );
        subscriber.complete();
      },
    });

    return () => {
      if (!finished) {
        traceLog(
          TRACE_CONTEXT,
          `⊘ ${label} stream unsubscribed after ${events} events (${elapsed(startedAt)})`,
        );
      }
      subscription.unsubscribe();
    };
  });

const wrapMethod = (
  label: string,
  original: AnyMethod,
  redacted: boolean,
): AnyMethod => {
  const describe = (value: unknown): string =>
    redacted ? REDACTED : safeSerialize(value);

  const wrapped = function (this: unknown, ...args: unknown[]): unknown {
    if (!isTraceEnabled()) {
      return original.apply(this, args);
    }

    const startedAt = performance.now();
    const logResult = (value: unknown): void =>
      traceLog(
        TRACE_CONTEXT,
        `← ${label} = ${describe(value)} (${elapsed(startedAt)})`,
      );
    const logError = (error: unknown): void =>
      traceLog(
        TRACE_CONTEXT,
        `✗ ${label} threw ${safeSerialize(error)} (${elapsed(startedAt)})`,
      );

    traceLog(TRACE_CONTEXT, `→ ${label}(${describe(args)})`);

    let result: unknown;
    try {
      result = original.apply(this, args);
    } catch (error) {
      logError(error);
      throw error;
    }

    if (isObservable(result)) {
      traceLog(
        TRACE_CONTEXT,
        `← ${label} = [Observable] (${elapsed(startedAt)})`,
      );
      return traceObservable(result, label, startedAt);
    }

    if (isPromiseLike(result)) {
      return Promise.resolve(result).then(
        (value) => {
          logResult(value);
          return value;
        },
        (error: unknown) => {
          logError(error);
          throw error;
        },
      );
    }

    logResult(result);
    return result;
  };

  copyMetadata(original, wrapped);
  return wrapped;
};

/** Logs every call of the class's own methods with arguments, result or error, and duration. */
export const TraceCalls =
  (options: TraceCallsOptions = {}): ClassDecorator =>
  (target) => {
    const prototype = target.prototype as Record<string, unknown>;
    const isRedacted = (method: string): boolean =>
      options.redact === 'all' || (options.redact?.includes(method) ?? false);

    for (const name of Object.getOwnPropertyNames(prototype)) {
      if (name === 'constructor' || options.skip?.includes(name)) {
        continue;
      }

      const descriptor = Object.getOwnPropertyDescriptor(prototype, name);
      if (!descriptor || typeof descriptor.value !== 'function') {
        continue;
      }

      Object.defineProperty(prototype, name, {
        ...descriptor,
        value: wrapMethod(
          `${target.name}.${name}`,
          descriptor.value as AnyMethod,
          isRedacted(name),
        ),
      });
    }
  };
