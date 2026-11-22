import { BaseCallbackHandler } from '@langchain/core/callbacks/base';
import { AIMessage, BaseMessage } from '@langchain/core/messages';
import type { ChatGeneration, LLMResult } from '@langchain/core/outputs';
import type { ChainValues } from '@langchain/core/utils/types';

import { safeSerialize } from 'src/tracing/safe-serialize';
import { traceLog } from 'src/tracing/trace-log';

import { getReplyText, getThoughtText } from '../utils/message-content';

const TRACE_CONTEXT = 'AiTrace';
const INDENT = '  ';

const readString = (value: unknown): string | undefined =>
  typeof value === 'string' ? value : undefined;

interface RunInfo {
  label: string;
  startedAt: number;
  parentRunId?: string;
  logged: boolean;
}

/** Logs graph nodes, model calls with thoughts and tool calls, and tool runs of one LangChain run tree. */
export class TraceCallbackHandler extends BaseCallbackHandler {
  name = 'TraceCallbackHandler';
  awaitHandlers = true;

  private readonly runs = new Map<string, RunInfo>();

  /**
   * @param loggedChains Chain run names to log, such as graph node names; other chains are skipped.
   */
  constructor(private readonly loggedChains: ReadonlySet<string>) {
    super();
  }

  handleChainStart(
    _chain: unknown,
    inputs: ChainValues,
    runId: string,
    parentRunId?: string,
    _tags?: string[],
    _metadata?: Record<string, unknown>,
    _runType?: string,
    runName?: string,
  ): void {
    const label = runName ?? 'chain';
    const logged = this.loggedChains.has(label);
    this.startRun(runId, parentRunId, label, logged);
    if (logged) {
      this.log(runId, `▶ ${label}(${safeSerialize(inputs)})`);
    }
  }

  handleChainEnd(outputs: ChainValues, runId: string): void {
    this.endRun(runId, (run) => `◀ ${run.label} = ${safeSerialize(outputs)}`);
  }

  handleChainError(error: unknown, runId: string): void {
    this.endRun(runId, (run) => `✗ ${run.label} threw ${safeSerialize(error)}`);
  }

  handleChatModelStart(
    _llm: unknown,
    messages: BaseMessage[][],
    runId: string,
    parentRunId?: string,
    _extraParams?: Record<string, unknown>,
    _tags?: string[],
    metadata?: Record<string, unknown>,
  ): void {
    const model = readString(metadata?.ls_model_name) ?? 'model';
    const prompt = readString(metadata?.prompt) ?? 'unknown prompt';
    const count = messages[0]?.length ?? 0;
    this.startRun(runId, parentRunId, model, true);
    this.log(runId, `🤖 ${model} [${prompt}] with ${count} messages`);
  }

  handleLLMEnd(output: LLMResult, runId: string): void {
    const message = (output.generations[0]?.[0] as ChatGeneration | undefined)
      ?.message;

    if (message) {
      const thought = getThoughtText(message).trim();
      if (thought) {
        this.log(runId, `${INDENT}💭 ${thought}`);
      }

      const reply = getReplyText(message).trim();
      if (reply) {
        this.log(runId, `${INDENT}💬 ${safeSerialize(reply)}`);
      }

      if (message instanceof AIMessage) {
        message.tool_calls?.forEach((toolCall) =>
          this.log(
            runId,
            `${INDENT}🔧 wants ${toolCall.name}(${safeSerialize(toolCall.args)})`,
          ),
        );
      }
    }

    const usage = (message as AIMessage | undefined)?.usage_metadata;
    const tokens = usage
      ? `, tokens in ${usage.input_tokens} / out ${usage.output_tokens}`
      : '';
    this.endRun(runId, (run) => `◀ ${run.label}${tokens}`);
  }

  handleLLMError(error: unknown, runId: string): void {
    this.endRun(runId, (run) => `✗ ${run.label} threw ${safeSerialize(error)}`);
  }

  handleToolStart(
    _tool: unknown,
    input: string,
    runId: string,
    parentRunId?: string,
    _tags?: string[],
    _metadata?: Record<string, unknown>,
    runName?: string,
  ): void {
    const label = runName ?? 'tool';
    this.startRun(runId, parentRunId, label, true);
    this.log(runId, `🔧 ${label}(${safeSerialize(input)})`);
  }

  handleToolEnd(output: unknown, runId: string): void {
    const content = output instanceof BaseMessage ? output.content : output;
    this.endRun(runId, (run) => `🔧 ${run.label} = ${safeSerialize(content)}`);
  }

  handleToolError(error: unknown, runId: string): void {
    this.endRun(runId, (run) => `✗ ${run.label} threw ${safeSerialize(error)}`);
  }

  private startRun(
    runId: string,
    parentRunId: string | undefined,
    label: string,
    logged: boolean,
  ): void {
    this.runs.set(runId, {
      label,
      startedAt: performance.now(),
      parentRunId,
      logged,
    });
  }

  private endRun(runId: string, format: (run: RunInfo) => string): void {
    const run = this.runs.get(runId);
    if (!run) {
      return;
    }
    if (run.logged) {
      const elapsed = Math.round(performance.now() - run.startedAt);
      this.log(runId, `${format(run)} (${elapsed}ms)`);
    }
    this.runs.delete(runId);
  }

  private depth(runId: string): number {
    let depth = 0;
    let parentId = this.runs.get(runId)?.parentRunId;
    while (parentId) {
      const parent = this.runs.get(parentId);
      if (!parent) {
        break;
      }
      if (parent.logged) {
        depth++;
      }
      parentId = parent.parentRunId;
    }
    return depth;
  }

  private log(runId: string, message: string): void {
    traceLog(TRACE_CONTEXT, `${INDENT.repeat(this.depth(runId))}${message}`);
  }
}
