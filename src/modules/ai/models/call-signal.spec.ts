import { RunnableBinding } from '@langchain/core/runnables';
import { tool } from '@langchain/core/tools';
import { ChatGoogle } from '@langchain/google';
import { z } from 'zod';

import { withCallSignal } from './call-signal';

jest.mock('eventsource-parser/stream', () => ({
  EventSourceParserStream: class {},
}));

describe('withCallSignal', () => {
  const model = new ChatGoogle({ model: 'gemini-test', apiKey: 'test-key' });
  const ping = tool(() => 'ok', {
    name: 'ping',
    description: 'Ping',
    schema: z.object({}),
  });

  it('binds the call signal together with the tools', () => {
    const signal = new AbortController().signal;

    const bound = withCallSignal(model, signal).bindTools([
      ping,
    ]) as RunnableBinding<unknown, unknown>;

    expect(bound.config).toMatchObject({ signal, tools: [ping] });
  });

  it('keeps the model settings and binds no tools in advance', () => {
    const wrapped = withCallSignal(model, new AbortController().signal);

    expect(wrapped.model).toBe('gemini-test');
    expect('tools' in wrapped).toBe(false);
    expect(
      (model.withConfig({}) as RunnableBinding<unknown, unknown>).config,
    ).not.toHaveProperty('signal');
  });
});
