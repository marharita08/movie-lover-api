import { createMiddleware } from 'langchain';

export interface FinalStepOptions {
  /** The step number, counted from 1, on which only the final tool is offered. */
  step: number;
  /** Name of the only tool offered on the final step. */
  toolName: string;
  /** Whether the model must call the final tool on that step. */
  force: boolean;
}

/** Offers only the final tool to the model on the given step, optionally forcing a call to it. */
export const createFinalStepMiddleware = ({
  step,
  toolName,
  force,
}: FinalStepOptions) => {
  let calls = 0;

  return createMiddleware({
    name: 'FinalStepMiddleware',
    wrapModelCall: (request, handler) => {
      calls++;

      if (calls < step) {
        return handler(request);
      }

      return handler({
        ...request,
        tools: request.tools.filter(
          (tool) => 'name' in tool && tool.name === toolName,
        ),
        toolChoice: force ? 'required' : 'auto',
      });
    },
  });
};
