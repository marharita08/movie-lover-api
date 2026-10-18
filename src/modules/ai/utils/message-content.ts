import { BaseMessage } from '@langchain/core/messages';

type ContentBlock = { type?: string; text?: unknown; thought?: unknown };

const getTextBlocks = (message: BaseMessage): ContentBlock[] => {
  if (typeof message.content === 'string') {
    return [{ type: 'text', text: message.content }];
  }

  return (message.content as ContentBlock[]).filter(
    (block) => block.type === 'text' && typeof block.text === 'string',
  );
};

/** Returns the concatenated thought-summary text of a Gemini message. */
export const getThoughtText = (message: BaseMessage): string =>
  getTextBlocks(message)
    .filter((block) => block.thought === true)
    .map((block) => block.text as string)
    .join('');

/** Returns the concatenated non-thought text of a message. */
export const getReplyText = (message: BaseMessage): string =>
  getTextBlocks(message)
    .filter((block) => block.thought !== true)
    .map((block) => block.text as string)
    .join('');
