import { AIMessage } from '@langchain/core/messages';
import type { ModelRequest } from 'langchain';

import { createFinalStepMiddleware } from './final-step.middleware';

describe('createFinalStepMiddleware', () => {
  const tools = [{ name: 'search_title' }, { name: 'submit_recommendations' }];
  const request = { tools, toolChoice: undefined } as unknown as ModelRequest;

  const toolCallReply = () =>
    new AIMessage({
      content: '',
      tool_calls: [{ id: '1', name: 'search_title', args: {} }],
    });

  const createHandler = () =>
    jest.fn((_req: ModelRequest) => Promise.resolve(toolCallReply()));

  const wrap = (middleware: ReturnType<typeof createFinalStepMiddleware>) =>
    middleware.wrapModelCall as unknown as (
      req: ModelRequest,
      handler: (req: ModelRequest) => Promise<AIMessage>,
    ) => Promise<AIMessage>;

  const run = async (force: boolean, calls: number) => {
    const wrapModelCall = wrap(
      createFinalStepMiddleware({
        step: 3,
        toolName: 'submit_recommendations',
        force,
      }),
    );
    const handler = createHandler();
    for (let call = 0; call < calls; call++) {
      await wrapModelCall(request, handler);
    }
    return handler.mock.calls.map(([req]) => req);
  };

  it('should pass the request unchanged before the final step', async () => {
    const requests = await run(true, 2);

    expect(requests).toEqual([request, request]);
  });

  it('should offer only the final tool and require a call to it on the final step', async () => {
    const requests = await run(true, 3);

    expect(requests[2]).toMatchObject({
      tools: [{ name: 'submit_recommendations' }],
      toolChoice: 'required',
    });
  });

  it('should offer only the final tool without forcing it when force is off', async () => {
    const requests = await run(false, 3);

    expect(requests[2]).toMatchObject({
      tools: [{ name: 'submit_recommendations' }],
      toolChoice: 'auto',
    });
  });

  it('should repeat a text-only reply as a forced call to the final tool', async () => {
    const wrapModelCall = wrap(
      createFinalStepMiddleware({
        step: 3,
        toolName: 'submit_recommendations',
        force: true,
      }),
    );
    const submitted = toolCallReply();
    const handler = jest
      .fn((_req: ModelRequest) => Promise.resolve(submitted))
      .mockResolvedValueOnce(new AIMessage('Here is a list'));

    const response = await wrapModelCall(request, handler);

    const requests = handler.mock.calls.map(([req]) => req);
    expect(requests[0]).toBe(request);
    expect(requests[1]).toMatchObject({
      tools: [{ name: 'submit_recommendations' }],
      toolChoice: 'required',
    });
    expect(response).toBe(submitted);
  });

  it('should return a text-only reply as is when force is off', async () => {
    const wrapModelCall = wrap(
      createFinalStepMiddleware({
        step: 3,
        toolName: 'submit_recommendations',
        force: false,
      }),
    );
    const reply = new AIMessage('Nothing found');
    const handler = jest.fn((_req: ModelRequest) => Promise.resolve(reply));

    const response = await wrapModelCall(request, handler);

    expect(handler).toHaveBeenCalledTimes(1);
    expect(response).toBe(reply);
  });

  it('should not repeat a text-only reply on the final step', async () => {
    const wrapModelCall = wrap(
      createFinalStepMiddleware({
        step: 1,
        toolName: 'submit_recommendations',
        force: true,
      }),
    );
    const handler = jest.fn((_req: ModelRequest) =>
      Promise.resolve(new AIMessage('Here is a list')),
    );

    await wrapModelCall(request, handler);

    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('should switch to the final step once the time limit has passed', async () => {
    jest.useFakeTimers({ now: 0 });
    try {
      const wrapModelCall = wrap(
        createFinalStepMiddleware({
          step: 10,
          toolName: 'submit_recommendations',
          force: true,
          finalAfterMs: 1_000,
        }),
      );
      const handler = createHandler();

      await wrapModelCall(request, handler);
      jest.setSystemTime(1_000);
      await wrapModelCall(request, handler);

      const requests = handler.mock.calls.map(([req]) => req);
      expect(requests[0]).toBe(request);
      expect(requests[1]).toMatchObject({
        tools: [{ name: 'submit_recommendations' }],
        toolChoice: 'required',
      });
    } finally {
      jest.useRealTimers();
    }
  });
});
