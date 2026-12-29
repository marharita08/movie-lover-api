import type { BaseChatModel } from '@langchain/core/language_models/chat_models';
import { Logger } from '@nestjs/common';
import { createMiddleware } from 'langchain';

import { withCallSignal } from './call-signal';
import { FlashRotation } from './flash-rotation';
import { ModelCallTimeoutError } from './model-errors';
import { ModelOption, runWithModelFallback } from './model-fallback';
import { ModelQuotaTracker } from './model-quota-tracker';

const logger = new Logger('ModelFallback');

export interface ModelFallbackMiddlewareOptions {
  /** Shared pointer to the Flash model each run tries first. */
  flash: FlashRotation<BaseChatModel>;
  /** Models used once the Flash model fails, in order. */
  lite: ModelOption<BaseChatModel>[];
  /** Shared record of models whose daily quota is exhausted. */
  quota: ModelQuotaTracker;
  /** Time a single model call may take before the next model is tried. */
  callTimeoutMs: number;
  /** Signal of the agent run; once aborted, no further model is tried. */
  signal?: AbortSignal;
}

/** Resolves with `call`; cancels it and rejects after `timeoutMs`, and rejects as soon as `signal` aborts. */
const withCallTimeout = async <T>(
  call: (callSignal: AbortSignal) => Promise<T>,
  modelName: string,
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<T> => {
  const controller = new AbortController();
  let timer: NodeJS.Timeout | undefined;
  let onAbort: (() => void) | undefined;
  const stop = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      logger.warn(
        `${modelName} sent no response within ${timeoutMs} ms, trying the next model`,
      );
      const error = new ModelCallTimeoutError(modelName, timeoutMs);
      controller.abort(error);
      reject(error);
    }, timeoutMs);
    onAbort = () => reject(signal?.reason as Error);
    signal?.addEventListener('abort', onAbort, { once: true });
  });

  try {
    return await Promise.race([call(controller.signal), stop]);
  } finally {
    clearTimeout(timer);
    if (onAbort) {
      signal?.removeEventListener('abort', onAbort);
    }
  }
};

/** Sends agent model calls to the current Flash model and, once it fails, to the lite models for the rest of the run. */
export const createModelFallbackMiddleware = ({
  flash,
  lite,
  quota,
  callTimeoutMs,
  signal,
}: ModelFallbackMiddlewareOptions) => {
  let flashFailed = false;

  return createMiddleware({
    name: 'ModelFallbackMiddleware',
    wrapModelCall: async (request, handler) => {
      const call = (model: BaseChatModel, name: string) =>
        withCallTimeout(
          (callSignal) =>
            Promise.resolve(
              handler({ ...request, model: withCallSignal(model, callSignal) }),
            ),
          name,
          callTimeoutMs,
          signal,
        );
      const option = flashFailed ? undefined : flash.pick(quota);

      if (option) {
        try {
          return await runWithModelFallback([option], call, quota, { signal });
        } catch (error) {
          signal?.throwIfAborted();
          flashFailed = true;
          flash.advancePast(option.name);
          logger.warn(
            `${option.name} failed (${error instanceof Error ? error.message : String(error)}), using lite models for the rest of this run`,
          );
        }
      }

      return runWithModelFallback(lite, call, quota, { signal });
    },
  });
};
