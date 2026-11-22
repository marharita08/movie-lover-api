import { Logger } from '@nestjs/common';
import { createWriteStream, mkdirSync, WriteStream } from 'fs';
import { join } from 'path';

const TRACE_LOG_DIR = join(process.cwd(), 'logs');
const TRACE_LOG_FILE = join(TRACE_LOG_DIR, 'trace.log');

const loggers = new Map<string, Logger>();
let fileStream: WriteStream | undefined;

/** Returns whether call tracing is enabled via the `TRACE_CALLS` env variable. */
export const isTraceEnabled = (): boolean => process.env.TRACE_CALLS === 'true';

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
