import { AIMessage, BaseMessage, ToolMessage } from '@langchain/core/messages';
import { createMiddleware } from 'langchain';

import { SubmissionResult } from './media-card-collector';

const parseSubmission = (
  message: ToolMessage,
): Partial<SubmissionResult> | null => {
  if (typeof message.content !== 'string') {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(message.content);
    return parsed && typeof parsed === 'object'
      ? (parsed as Partial<SubmissionResult>)
      : null;
  } catch {
    return null;
  }
};

const isFinalSubmission = (message: ToolMessage): boolean => {
  if (message.status === 'error') {
    return false;
  }
  const result = parseSubmission(message);
  if (!result || !Array.isArray(result.accepted)) {
    return false;
  }
  return (
    (Array.isArray(result.rejected) && result.rejected.length === 0) ||
    result.remainingSlots === 0 ||
    result.remainingSubmissions === 0
  );
};

/** Returns the tool results produced after the latest model message. */
const latestToolResults = (messages: BaseMessage[]): ToolMessage[] => {
  const lastModelIndex = messages.findLastIndex((message) =>
    AIMessage.isInstance(message),
  );
  return messages
    .slice(lastModelIndex + 1)
    .filter((message) => ToolMessage.isInstance(message));
};

/** Ends the agent run once `toolName` accepted cards with nothing left to replace or add. */
export const createSubmitFinishMiddleware = (toolName: string) =>
  createMiddleware({
    name: 'SubmitFinishMiddleware',
    beforeModel: {
      canJumpTo: ['end'],
      hook: (state) =>
        latestToolResults(state.messages).some(
          (message) => message.name === toolName && isFinalSubmission(message),
        )
          ? { jumpTo: 'end' }
          : undefined,
    },
  });
