import { IncomingMessage, ServerResponse } from 'http';
import { isObservable } from 'rxjs';

export const TRACE_MAX_LENGTH = 100;

const MASK = '"***"';
const SENSITIVE_KEY =
  /password|secret|credential|otp|token$|hash$|^code$|api_?key|private_?key|access_?key|authorization|cookie/i;
class LimitReachedError extends Error {}

/** Returns whether a property with this name holds a secret that must be masked. */
export const isSensitiveKey = (key: string): boolean => SENSITIVE_KEY.test(key);

const describeSpecial = (value: object): string | null => {
  if (Buffer.isBuffer(value)) {
    return `<Buffer ${value.length} bytes>`;
  }
  if (value instanceof IncomingMessage || value instanceof ServerResponse) {
    return `[${value.constructor.name}]`;
  }
  if (value instanceof Promise) {
    return '[Promise]';
  }
  if (isObservable(value)) {
    return '[Observable]';
  }
  if (value instanceof Error) {
    return JSON.stringify(`${value.name}: ${value.message}`);
  }
  if (value instanceof Date) {
    return Number.isNaN(value.getTime())
      ? '"Invalid Date"'
      : JSON.stringify(value.toISOString());
  }
  return null;
};

/** Serializes `value` to JSON-like text cut to `maxLength`, masking secrets and marking cycles. */
export const safeSerialize = (
  value: unknown,
  maxLength: number = TRACE_MAX_LENGTH,
): string => {
  let output = '';
  const ancestors: object[] = [];

  const append = (text: string): void => {
    output += text;
    if (output.length > maxLength) {
      throw new LimitReachedError();
    }
  };

  const readProperty = (source: object, key: string): unknown => {
    try {
      return (source as Record<string, unknown>)[key];
    } catch {
      return '[Unreadable]';
    }
  };

  const visitEntries = (entries: [string, unknown][]): void => {
    append('{');
    entries.forEach(([key, item], index) => {
      if (index > 0) {
        append(',');
      }
      append(`${JSON.stringify(key)}:`);
      if (isSensitiveKey(key)) {
        append(MASK);
      } else {
        visit(item);
      }
    });
    append('}');
  };

  const visitObject = (item: object): void => {
    const special = describeSpecial(item);
    if (special !== null) {
      append(special);
      return;
    }
    if (ancestors.includes(item)) {
      append('"[Circular]"');
      return;
    }

    ancestors.push(item);
    if (Array.isArray(item) || item instanceof Set) {
      append('[');
      Array.from(item as Iterable<unknown>).forEach((element, index) => {
        if (index > 0) {
          append(',');
        }
        visit(element);
      });
      append(']');
    } else if (item instanceof Map) {
      visitEntries(
        Array.from(item.entries()).map(([key, entry]) => [String(key), entry]),
      );
    } else {
      visitEntries(
        Object.keys(item)
          .map((key): [string, unknown] => [key, readProperty(item, key)])
          .filter(([, entry]) => entry !== undefined),
      );
    }
    ancestors.pop();
  };

  const visit = (item: unknown): void => {
    switch (typeof item) {
      case 'undefined':
        append('undefined');
        return;
      case 'string':
        append(JSON.stringify(item));
        return;
      case 'number':
      case 'boolean':
        append(String(item));
        return;
      case 'bigint':
        append(`${item}n`);
        return;
      case 'symbol':
        append(item.toString());
        return;
      case 'function':
        append(`[Function ${item.name || 'anonymous'}]`);
        return;
      default:
        if (item === null) {
          append('null');
          return;
        }
        visitObject(item as object);
    }
  };

  try {
    visit(value);
    return output;
  } catch (error) {
    if (error instanceof LimitReachedError) {
      return `${output.slice(0, maxLength)}…`;
    }
    throw error;
  }
};
