import type { BaseChatModel } from '@langchain/core/language_models/chat_models';
import { AIMessage, BaseMessage, HumanMessage } from '@langchain/core/messages';
import type { ChatResult } from '@langchain/core/outputs';
import { tool } from '@langchain/core/tools';
import { Annotation, END, START, StateGraph } from '@langchain/langgraph';
import { HttpStatus } from '@nestjs/common';
import { createAgent, FakeToolCallingModel } from 'langchain';
import { z } from 'zod';

import { FlashRotation } from './flash-rotation';
import { ModelCallTimeoutError } from './model-errors';
import { createModelFallbackMiddleware } from './model-fallback.middleware';
import { ModelQuotaTracker } from './model-quota-tracker';

type Request = { model: BaseChatModel; messages: unknown[] };
type Handler = (request: Request) => Promise<AIMessage>;

const CALL_TIMEOUT_MS = 20;

const fakeModel = (name: string) =>
  ({
    name,
    withConfig: (config: { signal?: AbortSignal }) => config,
  }) as unknown as BaseChatModel;

const callSignalOf = (model: BaseChatModel) =>
  (model.withConfig({}) as unknown as { signal: AbortSignal }).signal;

const withStatus = (statusCode: number, message = 'failed') =>
  Object.assign(new Error(message), { statusCode });

const hang = () => new Promise<AIMessage>(() => undefined);

const baseOf = (model: BaseChatModel) =>
  Object.getPrototypeOf(model) as BaseChatModel;

describe('createModelFallbackMiddleware', () => {
  const flashA = fakeModel('flash-a');
  const flashB = fakeModel('flash-b');
  const lite = fakeModel('lite');
  const flashModels = [
    { name: 'flash-a', model: flashA, retries: 1 },
    { name: 'flash-b', model: flashB, retries: 1 },
  ];
  const liteModels = [{ name: 'lite', model: lite, retries: 2 }];

  let quota: ModelQuotaTracker;
  let rotation: FlashRotation<BaseChatModel>;

  beforeEach(() => {
    quota = new ModelQuotaTracker();
    rotation = new FlashRotation(flashModels);
  });

  const wrap = (signal?: AbortSignal) =>
    createModelFallbackMiddleware({
      flash: rotation,
      lite: liteModels,
      quota,
      callTimeoutMs: CALL_TIMEOUT_MS,
      signal,
    }).wrapModelCall as unknown as (
      request: Request,
      handler: Handler,
    ) => Promise<AIMessage>;

  const modelsOf = (handler: jest.Mock<Promise<AIMessage>, [Request]>) =>
    handler.mock.calls.map(([request]) => baseOf(request.model));

  it('keeps using the current Flash model while it succeeds', async () => {
    const handler = jest.fn<Promise<AIMessage>, [Request]>(() =>
      Promise.resolve(new AIMessage('ok')),
    );
    const call = wrap();

    await call({ model: flashA, messages: [] }, handler);
    await call({ model: flashA, messages: [] }, handler);
    await wrap()({ model: flashA, messages: [] }, handler);

    expect(modelsOf(handler)).toEqual([flashA, flashA, flashA]);
  });

  it('keeps the rest of the request unchanged', async () => {
    const handler = jest.fn<Promise<AIMessage>, [Request]>(() =>
      Promise.resolve(new AIMessage('ok')),
    );
    const messages = [new AIMessage('history')];

    await wrap()({ model: lite, messages }, handler);

    const [[sent]] = handler.mock.calls;
    expect(baseOf(sent.model)).toBe(flashA);
    expect(sent.messages).toBe(messages);
  });

  it('uses lite models for the rest of the run after the Flash model hangs', async () => {
    const handler = jest.fn<Promise<AIMessage>, [Request]>((request) =>
      baseOf(request.model) === flashA
        ? hang()
        : Promise.resolve(new AIMessage('ok')),
    );
    const call = wrap();

    await call({ model: flashA, messages: [] }, handler);
    await call({ model: flashA, messages: [] }, handler);

    expect(modelsOf(handler)).toEqual([flashA, lite, lite]);
    expect(rotation.pick(quota)?.name).toBe('flash-b');
  });

  it('retries the Flash model once before switching to lite models', async () => {
    const handler = jest.fn<Promise<AIMessage>, [Request]>((request) =>
      baseOf(request.model) === flashA
        ? Promise.reject(withStatus(HttpStatus.SERVICE_UNAVAILABLE))
        : Promise.resolve(new AIMessage('ok')),
    );

    await wrap()({ model: flashA, messages: [] }, handler);

    expect(modelsOf(handler)).toEqual([flashA, flashA, lite]);
  });

  it('starts the next run with the next Flash model and wraps around', async () => {
    const failing = new Set<BaseChatModel>([flashA, flashB]);
    const handler = jest.fn<Promise<AIMessage>, [Request]>((request) =>
      failing.has(baseOf(request.model))
        ? Promise.reject(withStatus(HttpStatus.BAD_REQUEST))
        : Promise.resolve(new AIMessage('ok')),
    );

    await wrap()({ model: flashA, messages: [] }, handler);
    await wrap()({ model: flashA, messages: [] }, handler);
    failing.clear();
    await wrap()({ model: flashA, messages: [] }, handler);

    expect(modelsOf(handler)).toEqual([flashA, lite, flashB, lite, flashA]);
  });

  it('skips Flash models whose daily quota is exhausted', async () => {
    quota.block('flash-a', 60_000);
    const handler = jest.fn<Promise<AIMessage>, [Request]>(() =>
      Promise.resolve(new AIMessage('ok')),
    );

    await wrap()({ model: flashA, messages: [] }, handler);

    expect(modelsOf(handler)).toEqual([flashB]);
  });

  it('goes straight to lite models when every Flash model is out of quota', async () => {
    quota.block('flash-a', 60_000);
    quota.block('flash-b', 60_000);
    const handler = jest.fn<Promise<AIMessage>, [Request]>(() =>
      Promise.resolve(new AIMessage('ok')),
    );

    await wrap()({ model: flashA, messages: [] }, handler);

    expect(modelsOf(handler)).toEqual([lite]);
  });

  it('stops waiting, tries no other model and keeps the Flash pointer once the run is aborted', async () => {
    const controller = new AbortController();
    const handler = jest.fn<Promise<AIMessage>, [Request]>(() => {
      setTimeout(() => controller.abort(new Error('run cancelled')), 1);
      return hang();
    });

    await expect(
      wrap(controller.signal)({ model: flashA, messages: [] }, handler),
    ).rejects.toThrow('run cancelled');
    expect(handler).toHaveBeenCalledTimes(1);
    expect(rotation.pick(quota)?.name).toBe('flash-a');
  });

  it('cancels the call of a model that sent no response in time', async () => {
    const signals: AbortSignal[] = [];
    const handler = jest.fn<Promise<AIMessage>, [Request]>((request) => {
      signals.push(callSignalOf(request.model));
      return baseOf(request.model) === flashA
        ? hang()
        : Promise.resolve(new AIMessage('ok'));
    });

    await wrap()({ model: flashA, messages: [] }, handler);

    expect(signals.map((signal) => signal.aborted)).toEqual([true, false]);
    expect(signals[0].reason).toBeInstanceOf(ModelCallTimeoutError);
  });

  it('fails with a timeout error when the Flash and lite models all hang', async () => {
    const handler = jest.fn<Promise<AIMessage>, [Request]>(hang);

    await expect(
      wrap()({ model: flashA, messages: [] }, handler),
    ).rejects.toMatchObject({ name: 'TimeoutError' });
    expect(modelsOf(handler)).toEqual([flashA, lite]);
  });
});

describe('agent run cancelled inside an outer graph', () => {
  class SlowModel extends FakeToolCallingModel {
    readonly signals: (AbortSignal | undefined)[] = [];

    override bindTools(): this {
      return this;
    }

    override async _generate(
      messages: BaseMessage[],
      options: this['ParsedCallOptions'],
    ): Promise<ChatResult> {
      await new Promise((resolve) => setTimeout(resolve, 100));
      this.signals.push(options.signal);
      return super._generate(messages, options);
    }
  }

  it('stops the model call and runs no tool after the deadline', async () => {
    const submit = jest.fn(() => 'ok');
    const model = new SlowModel({
      toolCalls: [[{ name: 'submit', args: {}, id: 'call-1' }], []],
    });
    const options = [{ name: 'slow', model: model as BaseChatModel }];
    const State = Annotation.Root({ done: Annotation<boolean> });

    const outer = new StateGraph(State)
      .addNode('agent', async () => {
        const signal = AbortSignal.timeout(30);
        const agent = createAgent({
          model,
          tools: [
            tool(submit, {
              name: 'submit',
              description: 'Submits cards',
              schema: z.object({}),
            }),
          ],
          middleware: [
            createModelFallbackMiddleware({
              flash: new FlashRotation(options),
              lite: options,
              quota: new ModelQuotaTracker(),
              callTimeoutMs: 1_000,
              signal,
            }),
          ],
          signal,
        });
        const consume = async () => {
          const stream = await agent.stream(
            { messages: [new HumanMessage('hi')] },
            { streamMode: 'values', signal },
          );
          for await (const chunk of stream) {
            void chunk;
          }
        };
        await expect(consume()).rejects.toThrow();
        return { done: true };
      })
      .addEdge(START, 'agent')
      .addEdge('agent', END)
      .compile();

    await outer.invoke({});
    await new Promise((resolve) => setTimeout(resolve, 200));

    expect(model.signals.map((signal) => signal?.aborted)).toEqual([true]);
    expect(submit).not.toHaveBeenCalled();
  });
});
