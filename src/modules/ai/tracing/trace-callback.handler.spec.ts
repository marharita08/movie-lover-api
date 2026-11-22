import { AIMessage, HumanMessage } from '@langchain/core/messages';
import type { ChatGeneration } from '@langchain/core/outputs';
import { Annotation, END, START, StateGraph } from '@langchain/langgraph';
import { createAgent, FakeToolCallingModel, tool } from 'langchain';
import * as z from 'zod';

import { traceLog } from 'src/tracing/trace-log';

import { TraceCallbackHandler } from './trace-callback.handler';

jest.mock('src/tracing/trace-log', () => ({
  isTraceEnabled: jest.fn(() => true),
  traceLog: jest.fn(),
}));

const lines = (): string[] =>
  (traceLog as jest.Mock).mock.calls.map(([, message]) => message as string);

describe('TraceCallbackHandler', () => {
  beforeEach(() => (traceLog as jest.Mock).mockClear());

  it('logs graph nodes, nested agent model calls with prompt name and tool runs', async () => {
    const lookup = tool(({ query }) => `found ${query}`, {
      name: 'lookup',
      description: 'Looks up a title.',
      schema: z.object({ query: z.string() }),
    });
    const agent = createAgent({
      model: new FakeToolCallingModel({
        toolCalls: [
          [{ name: 'lookup', args: { query: 'Dune' }, id: 'c1' }],
          [],
        ],
      }),
      tools: [lookup],
    });
    const graph = new StateGraph(
      Annotation.Root({ text: Annotation<string>() }),
    )
      .addNode('library_agent', async () => {
        await agent
          .withConfig({ metadata: { prompt: 'LIBRARY_AGENT_PROMPT' } })
          .invoke({ messages: [new HumanMessage('Dune?')] });
        return { text: 'done' };
      })
      .addEdge(START, 'library_agent')
      .addEdge('library_agent', END)
      .compile();

    await graph.invoke(
      { text: '' },
      { callbacks: [new TraceCallbackHandler(new Set(['library_agent']))] },
    );

    const output = lines();
    expect(output[0]).toBe('▶ library_agent({"text":""})');
    expect(output).toContainEqual(
      expect.stringMatching(
        /^ {2}🤖 \S+ \[LIBRARY_AGENT_PROMPT\] with 1 messages$/,
      ),
    );
    expect(output).toContainEqual(
      expect.stringMatching(/^ {4}🔧 wants lookup\(\{"query":"Dune"\}\)$/),
    );
    expect(output).toContainEqual(
      expect.stringMatching(/^ {2}🔧 lookup = "found Dune" \(\d+ms\)$/),
    );
    expect(output[output.length - 1]).toMatch(
      /^◀ library_agent = \{"text":"done"\} \(\d+ms\)$/,
    );
    expect(output.some((line) => line.includes('model_request'))).toBe(false);
  });

  it('logs thoughts and reply text of a model response', () => {
    const handler = new TraceCallbackHandler(new Set());
    handler.handleChatModelStart(
      {},
      [[]],
      'run',
      undefined,
      undefined,
      undefined,
      {
        ls_model_name: 'gemini',
        prompt: 'TEXT_PROMPT',
      },
    );
    const generation: ChatGeneration = {
      text: '',
      message: new AIMessage({
        content: [
          { type: 'text', text: 'User wants sci-fi.', thought: true },
          { type: 'text', text: 'Here you go' },
        ],
      }),
    };
    handler.handleLLMEnd({ generations: [[generation]] }, 'run');

    expect(lines()).toEqual([
      '🤖 gemini [TEXT_PROMPT] with 0 messages',
      '  💭 User wants sci-fi.',
      '  💬 "Here you go"',
      expect.stringMatching(/^◀ gemini \(\d+ms\)$/),
    ]);
  });
});
