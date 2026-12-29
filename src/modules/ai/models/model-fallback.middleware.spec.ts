import type { BaseChatModel } from '@langchain/core/language_models/chat_models';
import { AIMessage } from '@langchain/core/messages';
import { HttpStatus } from '@nestjs/common';

import { createModelFallbackMiddleware } from './model-fallback.middleware';
import { ModelQuotaTracker } from './model-quota-tracker';

type Request = { model: BaseChatModel; messages: unknown[] };
type Handler = (request: Request) => Promise<AIMessage>;

const fakeModel = (name: string) => ({ name }) as unknown as BaseChatModel;

describe('createModelFallbackMiddleware', () => {
  const first = fakeModel('first');
  const second = fakeModel('second');
  const models = [
    { name: 'first', model: first },
    { name: 'second', model: second },
  ];

  const wrap = (quota: ModelQuotaTracker) =>
    createModelFallbackMiddleware(models, quota).wrapModelCall as unknown as (
      request: Request,
      handler: Handler,
    ) => Promise<AIMessage>;

  it('sends the call to the next model when the first is out of daily quota', async () => {
    const quota = new ModelQuotaTracker();
    const reply = new AIMessage('done');
    const handler = jest.fn<Promise<AIMessage>, [Request]>((request) =>
      request.model === first
        ? Promise.reject(
            Object.assign(new Error('requests per day limit exceeded'), {
              statusCode: HttpStatus.TOO_MANY_REQUESTS,
            }),
          )
        : Promise.resolve(reply),
    );

    const result = await wrap(quota)({ model: first, messages: [] }, handler);

    expect(result).toBe(reply);
    expect(handler.mock.calls.map(([request]) => request.model)).toEqual([
      first,
      second,
    ]);
    expect(quota.isBlocked('first')).toBe(true);
  });

  it('keeps the rest of the request unchanged', async () => {
    const handler = jest.fn<Promise<AIMessage>, [Request]>(() =>
      Promise.resolve(new AIMessage('ok')),
    );
    const messages = [new AIMessage('history')];

    await wrap(new ModelQuotaTracker())({ model: second, messages }, handler);

    expect(handler).toHaveBeenCalledWith({ model: first, messages });
  });
});
