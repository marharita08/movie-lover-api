import type { BaseChatModel } from '@langchain/core/language_models/chat_models';
import { createMiddleware } from 'langchain';

import { ModelOption, runWithModelFallback } from './model-fallback';
import { ModelQuotaTracker } from './model-quota-tracker';

/** Sends each agent model call to the first model in `models` that succeeds, skipping models without daily quota. */
export const createModelFallbackMiddleware = (
  models: ModelOption<BaseChatModel>[],
  quota: ModelQuotaTracker,
) =>
  createMiddleware({
    name: 'ModelFallbackMiddleware',
    wrapModelCall: (request, handler) =>
      runWithModelFallback(
        models,
        async (model) => handler({ ...request, model }),
        quota,
      ),
  });
