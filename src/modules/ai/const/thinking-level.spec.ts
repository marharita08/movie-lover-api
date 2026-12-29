import { ChatGoogle } from '@langchain/google';

import {
  AGENT_FLASH_MODELS,
  AGENT_LITE_MODELS,
  AGENT_THINKING_LEVEL,
} from './const';

const AGENT_MODELS = [...AGENT_FLASH_MODELS, ...AGENT_LITE_MODELS];

jest.mock('eventsource-parser/stream', () => ({
  EventSourceParserStream: class {},
}));

describe('agent thinking level', () => {
  it.each(AGENT_MODELS)(
    'makes %s request thought summaries at the agent thinking level',
    (model) => {
      const chat = new ChatGoogle({
        model,
        apiKey: 'test-key',
        thinkingLevel: AGENT_THINKING_LEVEL,
      });

      expect(
        chat.invocationParams({}).generationConfig?.thinkingConfig,
      ).toEqual({
        includeThoughts: true,
        thinkingLevel: AGENT_THINKING_LEVEL.toUpperCase(),
      });
    },
  );
});
