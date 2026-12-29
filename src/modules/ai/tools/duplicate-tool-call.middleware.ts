import { ToolMessage } from '@langchain/core/messages';
import { createMiddleware } from 'langchain';

const ALREADY_CALLED_NOTE =
  'This exact call was already made in this turn. Reuse this result instead of calling it again.';

const stableStringify = (value: unknown): string => {
  if (Array.isArray(value)) {
    return `[${value.map(stableStringify).join(',')}]`;
  }
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, item]) => item !== undefined)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, item]) => `${JSON.stringify(key)}:${stableStringify(item)}`);
    return `{${entries.join(',')}}`;
  }
  return JSON.stringify(value);
};

const parseResult = (content: string): unknown => {
  try {
    return JSON.parse(content);
  } catch {
    return content;
  }
};

/** Returns the stored result for a repeated tool call with the same arguments instead of running the tool again. */
export const createDuplicateToolCallMiddleware = (
  uncachedTools: ReadonlySet<string>,
) => {
  const results = new Map<string, string>();

  return createMiddleware({
    name: 'DuplicateToolCallMiddleware',
    wrapToolCall: async (request, handler) => {
      const { toolCall } = request;

      if (uncachedTools.has(toolCall.name)) {
        return handler(request);
      }

      const key = `${toolCall.name}:${stableStringify(toolCall.args)}`;
      const cached = results.get(key);

      if (cached !== undefined) {
        return new ToolMessage({
          content: JSON.stringify({
            alreadyCalled: true,
            note: ALREADY_CALLED_NOTE,
            result: parseResult(cached),
          }),
          tool_call_id: toolCall.id ?? '',
          name: toolCall.name,
        });
      }

      const response = await handler(request);

      if (
        ToolMessage.isInstance(response) &&
        typeof response.content === 'string'
      ) {
        results.set(key, response.content);
      }

      return response;
    },
  });
};
