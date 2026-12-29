import { AIMessage, BaseMessage, ToolMessage } from '@langchain/core/messages';

import { TRACE_ENTRY_MAX_LENGTH } from '../const/const';
import { truncate } from '../tools/media-summary';

import { getReplyText, getThoughtText } from './message-content';

/** Formats the agent messages of one turn as a plain-text log of reasoning, tool calls and tool results. */
export const formatWorkLog = (trace: BaseMessage[]): string =>
  trace
    .flatMap((message) => {
      if (AIMessage.isInstance(message)) {
        const thought = getThoughtText(message).trim();
        const note = getReplyText(message).trim();

        return [
          thought && `Reasoning: ${truncate(thought, TRACE_ENTRY_MAX_LENGTH)}`,
          ...(message.tool_calls ?? []).map(
            (call) => `Called ${call.name}(${JSON.stringify(call.args)})`,
          ),
          note && `Agent note: ${truncate(note, TRACE_ENTRY_MAX_LENGTH)}`,
        ];
      }

      if (ToolMessage.isInstance(message)) {
        const content =
          typeof message.content === 'string'
            ? message.content
            : JSON.stringify(message.content);
        return [
          `Result of ${message.name ?? 'tool'}: ${truncate(content, TRACE_ENTRY_MAX_LENGTH)}`,
        ];
      }

      return [];
    })
    .filter(Boolean)
    .join('\n');
