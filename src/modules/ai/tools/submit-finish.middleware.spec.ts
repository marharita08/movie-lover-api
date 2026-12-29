import { AIMessage, BaseMessage, HumanMessage } from '@langchain/core/messages';
import { tool } from '@langchain/core/tools';
import { createAgent, FakeToolCallingModel } from 'langchain';
import { z } from 'zod';

import { createSubmitFinishMiddleware } from './submit-finish.middleware';

const SUBMIT = 'submit_recommendations';

const runAgent = async (result: unknown, toolName = SUBMIT) => {
  const submit = tool(() => JSON.stringify(result), {
    name: toolName,
    description: 'Submits cards',
    schema: z.object({}),
  });
  const agent = createAgent({
    model: new FakeToolCallingModel({
      toolCalls: [[{ name: toolName, args: {}, id: 'call-1' }], []],
    }),
    tools: [submit],
    middleware: [createSubmitFinishMiddleware(SUBMIT)],
  });

  const { messages } = (await agent.invoke({
    messages: [new HumanMessage('Recommend something')],
  })) as { messages: BaseMessage[] };

  return messages.filter((message) => AIMessage.isInstance(message)).length;
};

const accepted = [{ tmdbId: 603, type: 'movie' }];

describe('createSubmitFinishMiddleware', () => {
  it('ends the run right after a submission with nothing rejected', async () => {
    await expect(
      runAgent({
        accepted,
        rejected: [],
        remainingSlots: 4,
        remainingSubmissions: 2,
      }),
    ).resolves.toBe(1);
  });

  it('ends the run when no card slots are left', async () => {
    await expect(
      runAgent({
        accepted,
        rejected: [{ tmdbId: 1, type: 'movie', reason: 'card_limit_reached' }],
        remainingSlots: 0,
        remainingSubmissions: 2,
      }),
    ).resolves.toBe(1);
  });

  it('ends the run when no submissions are left', async () => {
    await expect(
      runAgent({
        accepted,
        rejected: [{ tmdbId: 1, type: 'movie', reason: 'duplicate' }],
        remainingSlots: 3,
        remainingSubmissions: 0,
      }),
    ).resolves.toBe(1);
  });

  it('lets the model submit replacements when cards were rejected', async () => {
    await expect(
      runAgent({
        accepted,
        rejected: [
          { tmdbId: 1, type: 'movie', reason: 'already_in_user_lists' },
        ],
        remainingSlots: 3,
        remainingSubmissions: 2,
      }),
    ).resolves.toBe(2);
  });

  it('keeps going after a failed submission', async () => {
    await expect(runAgent({ error: 'Request failed' })).resolves.toBe(2);
  });

  it('ignores other tools', async () => {
    await expect(
      runAgent(
        { accepted, rejected: [], remainingSlots: 0, remainingSubmissions: 0 },
        'discover',
      ),
    ).resolves.toBe(2);
  });
});
