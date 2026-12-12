import { ChatGoogle } from '@langchain/google';

import {
  AGENT_FALLBACK_THINKING_BUDGET,
  AGENT_THINKING_BUDGET,
  GeminiModel,
} from './const';

jest.mock('eventsource-parser/stream', () => ({
  EventSourceParserStream: class {},
}));

describe('agent thinking budgets', () => {
  it.each([
    [GeminiModel.FLASH, AGENT_THINKING_BUDGET],
    [GeminiModel.FLASH_LITE, AGENT_FALLBACK_THINKING_BUDGET],
  ])(
    'make %s request thought summaries from Gemini',
    (model, thinkingBudget) => {
      const chat = new ChatGoogle({
        model,
        apiKey: 'test-key',
        thinkingBudget,
      });

      expect(
        chat.invocationParams({}).generationConfig?.thinkingConfig,
      ).toEqual({ includeThoughts: true, thinkingBudget });
    },
  );
});
