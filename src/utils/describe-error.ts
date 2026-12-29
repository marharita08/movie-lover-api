import axios from 'axios';

const tmdbStatusMessage = (data: unknown): string | undefined => {
  if (data && typeof data === 'object' && 'status_message' in data) {
    const { status_message } = data;
    return typeof status_message === 'string' ? status_message : undefined;
  }
  return undefined;
};

/** Describes `error` in one line for logs, without request headers or settings. */
export const describeError = (error: unknown): string => {
  if (axios.isAxiosError(error)) {
    const method = error.config?.method?.toUpperCase() ?? 'REQUEST';
    const url = error.config?.url ?? '';
    const status = error.response?.status ?? error.code ?? 'no response';
    const message = tmdbStatusMessage(error.response?.data) ?? error.message;
    return `${method} ${url} → ${status}: ${message}`;
  }

  if (error instanceof Error) {
    return `${error.name}: ${error.message}`;
  }

  if (typeof error === 'string') {
    return error;
  }

  try {
    return JSON.stringify(error) ?? String(error);
  } catch {
    return 'Unknown error';
  }
};

/** Returns the stack trace of `error`, or undefined if it has none. */
export const errorStack = (error: unknown): string | undefined =>
  error instanceof Error ? error.stack : undefined;
