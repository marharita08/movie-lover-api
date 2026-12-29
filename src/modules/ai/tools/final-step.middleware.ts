import { AIMessage } from '@langchain/core/messages';
import { createMiddleware } from 'langchain';

export interface FinalStepOptions {
  /** The step number, counted from 1, on which only the final tool is offered. */
  step: number;
  /** Name of the only tool offered on the final step. */
  toolName: string;
  /** Whether the model must call the final tool on that step and after a reply without tool calls. */
  force: boolean;
  /** Time since the middleware was created after which every model call is the final step. */
  finalAfterMs?: number;
}

const hasToolCalls = (response: unknown): boolean =>
  !AIMessage.isInstance(response) || (response.tool_calls?.length ?? 0) > 0;

/** Offers only the final tool on the given step, once `finalAfterMs` has passed, or, with `force`, after a reply without tool calls. */
export const createFinalStepMiddleware = ({
  step,
  toolName,
  force,
  finalAfterMs,
}: FinalStepOptions) => {
  const startedAt = Date.now();
  let calls = 0;

  return createMiddleware({
    name: 'FinalStepMiddleware',
    wrapModelCall: async (request, handler) => {
      const finalRequest = {
        ...request,
        tools: request.tools.filter(
          (tool) => 'name' in tool && tool.name === toolName,
        ),
        toolChoice: force ? ('required' as const) : ('auto' as const),
      };

      calls++;
      const outOfTime =
        finalAfterMs !== undefined && Date.now() - startedAt >= finalAfterMs;

      if (calls >= step || outOfTime) {
        return handler(finalRequest);
      }

      const response = await handler(request);
      return force && !hasToolCalls(response)
        ? handler(finalRequest)
        : response;
    },
  });
};
