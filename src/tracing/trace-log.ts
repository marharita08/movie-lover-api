import { Logger } from '@nestjs/common';
import { AsyncLocalStorage } from 'async_hooks';
import type { NextFunction, Request, Response } from 'express';
import { createWriteStream, mkdirSync, WriteStream } from 'fs';
import { join } from 'path';

const TRACE_LOG_DIR = join(process.cwd(), 'logs');
const TRACE_LOG_FILE = join(TRACE_LOG_DIR, 'trace.log');

const loggers = new Map<string, Logger>();
const suppressedContext = new AsyncLocalStorage<true>();
let fileStream: WriteStream | undefined;

/** Returns whether call tracing is enabled via `TRACE_CALLS` and not suppressed for the current call chain. */
export const isTraceEnabled = (): boolean =>
  process.env.TRACE_CALLS === 'true' && !suppressedContext.getStore();

/** Runs `fn` so that no calls made from it, synchronously or asynchronously, are traced. */
export const runWithoutTracing = <T>(fn: () => T): T =>
  suppressedContext.run(true, fn);

/** Express middleware that disables tracing for the rest of the request. */
export const skipTracingMiddleware = (
  _req: Request,
  _res: Response,
  next: NextFunction,
): void => runWithoutTracing(next);

const getLogger = (context: string): Logger => {
  let logger = loggers.get(context);
  if (!logger) {
    logger = new Logger(context);
    loggers.set(context, logger);
  }
  return logger;
};

const getFileStream = (): WriteStream => {
  if (!fileStream) {
    mkdirSync(TRACE_LOG_DIR, { recursive: true });
    fileStream = createWriteStream(TRACE_LOG_FILE, { flags: 'a' });
    fileStream.write(
      `===== app start ${new Date().toISOString()} (pid ${process.pid}) =====\n`,
    );
  }
  return fileStream;
};

/** Writes a trace line to the console and appends it to `logs/trace.log`. */
export const traceLog = (context: string, message: string): void => {
  getLogger(context).log(message);
  getFileStream().write(
    `${new Date().toISOString()} [${context}] ${message}\n`,
  );
};
