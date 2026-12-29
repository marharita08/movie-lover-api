import type { BaseChatModel } from '@langchain/core/language_models/chat_models';
import type { RunnableConfig } from '@langchain/core/runnables';

/** Returns a copy of `model` whose calls are cancelled once `signal` aborts. */
export const withCallSignal = <M extends BaseChatModel>(
  model: M,
  signal: AbortSignal,
): M => {
  const wrapped = Object.create(model) as M;
  wrapped.withConfig = (config: Partial<RunnableConfig>) =>
    model.withConfig({ ...config, signal });
  return wrapped;
};
