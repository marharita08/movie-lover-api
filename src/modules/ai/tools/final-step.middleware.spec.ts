import { AIMessage } from '@langchain/core/messages';
import type { ModelRequest } from 'langchain';

import { createFinalStepMiddleware } from './final-step.middleware';

describe('createFinalStepMiddleware', () => {
  const tools = [{ name: 'search_title' }, { name: 'submit_recommendations' }];
  const request = { tools, toolChoice: undefined } as unknown as ModelRequest;

  const createHandler = () =>
    jest.fn((_req: ModelRequest) => Promise.resolve(new AIMessage('ok')));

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
});
