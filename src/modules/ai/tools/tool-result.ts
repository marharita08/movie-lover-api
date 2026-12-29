import { Logger, NotFoundException } from '@nestjs/common';

import { describeError } from 'src/utils';

const logger = new Logger('AgentTools');

/** Runs a tool body and serializes its result, or a short error object if it throws. */
export const toToolResult = async (
  toolName: string,
  run: () => Promise<unknown>,
): Promise<string> => {
  try {
    return JSON.stringify(await run());
  } catch (error) {
    logger.warn(`Tool ${toolName} failed: ${describeError(error)}`);
    return JSON.stringify({
      error:
        error instanceof NotFoundException ? 'Not found' : 'Request failed',
    });
  }
};
