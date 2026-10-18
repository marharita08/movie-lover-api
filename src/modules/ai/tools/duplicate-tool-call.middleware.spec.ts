import { ToolMessage } from '@langchain/core/messages';
import type { ToolCallHandler, ToolCallRequest } from 'langchain';

import { createDuplicateToolCallMiddleware } from './duplicate-tool-call.middleware';

describe('createDuplicateToolCallMiddleware', () => {
  const request = (name: string, args: Record<string, unknown>, id = 'call') =>
    ({ toolCall: { id, name, args } }) as unknown as ToolCallRequest;

  const createHandler = () =>
    jest.fn((req: ToolCallRequest) =>
      Promise.resolve(
        new ToolMessage({
          content: JSON.stringify({ calledWith: req.toolCall.args }),
          tool_call_id: req.toolCall.id ?? '',
          name: req.toolCall.name,
        }),
      ),
    );

  const wrap = (
    middleware: ReturnType<typeof createDuplicateToolCallMiddleware>,
  ) =>
    middleware.wrapToolCall as unknown as (
      req: ToolCallRequest,
      handler: ToolCallHandler,
    ) => Promise<ToolMessage>;

  it('should return the stored result for a repeated call with the same arguments in any key order', async () => {
    const wrapToolCall = wrap(createDuplicateToolCallMiddleware(new Set()));
    const handler = createHandler();

    await wrapToolCall(
      request('search_title', { query: 'Bridgerton', type: 'tv' }, 'first'),
      handler,
    );
    const repeated = await wrapToolCall(
      request('search_title', { type: 'tv', query: 'Bridgerton' }, 'second'),
      handler,
    );

    expect(handler).toHaveBeenCalledTimes(1);
    expect(repeated.tool_call_id).toBe('second');
    expect(JSON.parse(repeated.content as string)).toEqual({
      alreadyCalled: true,
      note: expect.stringContaining('already made'),
      result: { calledWith: { query: 'Bridgerton', type: 'tv' } },
    });
  });

  it('should run the tool again when the arguments differ', async () => {
    const wrapToolCall = wrap(createDuplicateToolCallMiddleware(new Set()));
    const handler = createHandler();

    await wrapToolCall(request('search_title', { query: 'A' }), handler);
    await wrapToolCall(request('search_title', { query: 'B' }), handler);

    expect(handler).toHaveBeenCalledTimes(2);
  });

  it('should never cache the excluded tools', async () => {
    const wrapToolCall = wrap(
      createDuplicateToolCallMiddleware(new Set(['submit_recommendations'])),
    );
    const handler = createHandler();
    const args = { items: [{ tmdbId: 1 }] };

    await wrapToolCall(request('submit_recommendations', args), handler);
    await wrapToolCall(request('submit_recommendations', args), handler);

    expect(handler).toHaveBeenCalledTimes(2);
  });

  it('should keep results separate between middleware instances', async () => {
    const handler = createHandler();

    await wrap(createDuplicateToolCallMiddleware(new Set()))(
      request('search_title', { query: 'A' }),
      handler,
    );
    await wrap(createDuplicateToolCallMiddleware(new Set()))(
      request('search_title', { query: 'A' }),
      handler,
    );

    expect(handler).toHaveBeenCalledTimes(2);
  });
});
