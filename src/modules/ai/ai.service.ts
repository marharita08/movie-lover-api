import {
  AIMessage,
  BaseMessage,
  HumanMessage,
  SystemMessage,
} from '@langchain/core/messages';
import type { ClientTool } from '@langchain/core/tools';
import { ChatGoogle } from '@langchain/google';
import {
  Annotation,
  END,
  LangGraphRunnableConfig,
  START,
  StateGraph,
} from '@langchain/langgraph';
import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  InternalServerErrorException,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import {
  type AnyAgentMiddleware,
  createAgent,
  modelCallLimitMiddleware,
  toolCallLimitMiddleware,
} from 'langchain';

import { geminiConfig } from 'src/config';
import { TranslationKeys } from 'src/const/translations/keys';
import {
  ChatMessage,
  Language,
  MediaItemRecommendation,
  MediaType,
  MessageAuthor,
} from 'src/entities';
import { TraceCalls } from 'src/tracing/trace-calls.decorator';
import { isTraceEnabled } from 'src/tracing/trace-log';
import { describeError, errorStack } from 'src/utils';

import { LibraryToolsService } from '../list/library-tools.service';
import { TmdbService } from '../tmdb/tmdb.service';
import { TranslationService } from '../translation/translation.service';
import { MAX_PREFERENCE_LENGTH } from '../user-preference/const/user-preference-limits';

import {
  AGENT_CALL_TIMEOUT_MS,
  AGENT_DEADLINE_MS,
  AGENT_FINAL_STEP_AFTER_MS,
  AGENT_FLASH_MODELS,
  AGENT_LITE_MODELS,
  AGENT_MODEL_CALL_LIMIT,
  AGENT_RECURSION_LIMIT,
  AGENT_THINKING_LEVEL,
  AGENT_TOOL_CALL_LIMIT,
  CHAT_AGENT_MODEL_CALL_LIMIT,
  ChatIntent,
  COMPLETE_FINISH_REASON,
  FLASH_RETRIES,
  MAX_LIST_NAME_LENGTH,
  PRECISE_CALL_TIMEOUT_MS,
  ROUTER_HISTORY_MESSAGES,
  SUMMARY_MAX_WORDS,
  TASTE_DATA_LIMITS,
  TASTE_PROFILE_MAX_WORDS,
  TEXT_DEADLINE_MS,
  TEXT_FIRST_CHUNK_TIMEOUT_MS,
  TEXT_MODELS,
  THEME_MIN_TITLES,
} from './const/const';
import {
  AiReplyDto,
  AiStreamEvent,
  AiStreamEventType,
} from './dto/ai-stream-event.dto';
import { ConversationRequestDto } from './dto/conversation-request.dto';
import { MediaCardDto } from './dto/media-card.dto';
import {
  RouterDecisionDto,
  routerDecisionSchema,
} from './dto/router-decision.dto';
import { TasteProfileSourceDto } from './dto/taste-profile-source.dto';
import { FlashRotation } from './models/flash-rotation';
import { getStatusCode, isDailyQuotaError } from './models/model-errors';
import { ModelOption, runWithModelFallback } from './models/model-fallback';
import { createModelFallbackMiddleware } from './models/model-fallback.middleware';
import { ModelQuotaTracker } from './models/model-quota-tracker';
import {
  CHAT_AGENT_PROMPT,
  EMPTY_WORK_LOG,
  EXCLUDE_LIBRARY_TITLES_RULE,
  INCLUDE_LIBRARY_TITLES_RULE,
  LIBRARY_AGENT_PROMPT,
  LISTS_CONTEXT,
  NO_CARDS,
  NO_EXISTING_SUMMARY,
  NO_LISTS_CONTEXT,
  NO_PREFERENCES_CONTEXT,
  NO_SUMMARY_CONTEXT,
  NO_TASTE_DIGEST_CONTEXT,
  NO_TASTE_PROFILE_CONTEXT,
  PREFERENCES_CONTEXT,
  RECOMMEND_AGENT_PROMPT,
  ROUTER_PROMPT,
  SUMMARY_CONTEXT,
  SUMMARY_PROMPT,
  TASTE_DIGEST_CONTEXT,
  TASTE_PROFILE_CONTEXT,
  TASTE_PROFILE_PROMPT,
  TASTE_SEARCH_RULES,
  TEXT_PROMPT,
  THEME_CANDIDATES_CONTEXT,
  THEME_DIGEST_CONTEXT,
  THEME_SEARCH_RULES,
} from './prompts/conversation.prompts';
import { createDuplicateToolCallMiddleware } from './tools/duplicate-tool-call.middleware';
import {
  createFinalStepMiddleware,
  FinalStepOptions,
} from './tools/final-step.middleware';
import { KnownTitlesFilter } from './tools/known-titles-filter';
import { LibraryAgentToolsService } from './tools/library-agent-tools.service';
import { CardSource, MediaCardCollector } from './tools/media-card-collector';
import { PreferenceAgentToolsService } from './tools/preference-agent-tools.service';
import { PreferenceRefs } from './tools/preference-refs';
import { SeenMediaTracker } from './tools/seen-media-tracker';
import { createSubmitFinishMiddleware } from './tools/submit-finish.middleware';
import { ThemeCandidatesService } from './tools/theme-candidates.service';
import { TmdbAgentToolsService } from './tools/tmdb-agent-tools.service';
import { TraceCallbackHandler } from './tracing/trace-callback.handler';
import { resolveCardLimit } from './utils/card-limit';
import { formatAssistantMessage } from './utils/chat-history';
import { toMediaKey } from './utils/media-key';
import {
  getFinishReason,
  getReplyText,
  getThoughtText,
} from './utils/message-content';
import { formatTasteDigest } from './utils/taste-digest';
import { fillTemplate } from './utils/template';
import { normalizeTheme } from './utils/theme';
import { formatThemeCandidates } from './utils/theme-candidates';
import { formatThemeDigest } from './utils/theme-digest';
import { formatWorkLog } from './utils/work-log';

const ABORT_ERROR_NAMES = new Set(['AbortError', 'TimeoutError']);

const MODEL_CALL_LIMIT_ERROR_NAME = 'ModelCallLimitMiddlewareError';

const toError = (error: unknown): Error =>
  error instanceof Error ? error : new Error(String(error));

/** Returns whether `error` was thrown by the model call limit middleware. */
const isModelCallLimitError = (error: unknown): boolean =>
  error instanceof Error && error.name === MODEL_CALL_LIMIT_ERROR_NAME;

const CHAT_TOOL_NAMES = new Set([
  'search_title',
  'get_details',
  'search_person',
  'person_credits',
]);

const CHECK_IN_LIBRARY_TOOL = 'check_in_library';

const DEFAULT_DECISION: RouterDecisionDto = {
  intent: ChatIntent.RECOMMEND,
  includeLibraryTitles: false,
  requestedCount: null,
  wantsAll: false,
  theme: null,
};

enum GraphNode {
  ROUTER = 'router',
  CHAT_AGENT = 'chat_agent',
  LIBRARY_AGENT = 'library_agent',
  RECOMMEND_AGENT = 'recommend_agent',
  RESOLVE_MEDIA = 'resolve_media',
  TEXT = 'write_text',
}

const traceConfig = (prompt?: string) => ({
  ...(prompt ? { metadata: { prompt } } : {}),
  ...(isTraceEnabled()
    ? {
        callbacks: [
          new TraceCallbackHandler(new Set<string>(Object.values(GraphNode))),
        ],
      }
    : {}),
});

const INTENT_NODES = {
  [ChatIntent.CHAT]: GraphNode.CHAT_AGENT,
  [ChatIntent.LIBRARY_QUERY]: GraphNode.LIBRARY_AGENT,
  [ChatIntent.RECOMMEND]: GraphNode.RECOMMEND_AGENT,
} as const;

const ConversationState = Annotation.Root({
  decision: Annotation<RouterDecisionDto>(),
  trace: Annotation<BaseMessage[]>(),
  cards: Annotation<MediaCardDto[]>(),
  mediaItems: Annotation<MediaItemRecommendation[]>(),
  text: Annotation<string>(),
  isError: Annotation<boolean>(),
  usesThemeOnly: Annotation<boolean>(),
});

type ConversationStateType = typeof ConversationState.State;
type ConversationStateUpdate = typeof ConversationState.Update;
type Emit = (event: AiStreamEvent) => void;
type ResearchAgent = ReturnType<typeof createAgent>;

interface TurnContext {
  request: ConversationRequestDto;
  history: BaseMessage[];
  sharedValues: Record<string, string>;
  tracker: SeenMediaTracker;
  preferenceRefs: PreferenceRefs;
}

interface RecommendContext {
  values: Record<string, string>;
  usesThemeOnly: boolean;
}

interface AgentRun {
  trace: BaseMessage[];
  error?: unknown;
}

@TraceCalls({ redact: ['createModel'], skip: ['sanitizeText'] })
@Injectable()
export class AiService {
  private readonly logger = new Logger(AiService.name);
  private readonly quota = new ModelQuotaTracker();
  private readonly agentFlash: FlashRotation<ChatGoogle>;
  private readonly agentFlashModels: ModelOption<ChatGoogle>[];
  private readonly agentLiteModels: ModelOption<ChatGoogle>[];
  private readonly textModels: ModelOption<ChatGoogle>[];
  private readonly preciseModels: ModelOption<ChatGoogle>[];

  constructor(
    private readonly i18n: TranslationService,
    @Inject(geminiConfig.KEY)
    private readonly config: ConfigType<typeof geminiConfig>,
    private readonly tmdbAgentTools: TmdbAgentToolsService,
    private readonly libraryAgentTools: LibraryAgentToolsService,
    private readonly preferenceAgentTools: PreferenceAgentToolsService,
    private readonly themeCandidates: ThemeCandidatesService,
    private readonly libraryToolsService: LibraryToolsService,
    private readonly tmdbService: TmdbService,
  ) {
    this.agentFlashModels = AGENT_FLASH_MODELS.map((name) =>
      this.createModel(name, {
        thinkingLevel: AGENT_THINKING_LEVEL,
        retries: FLASH_RETRIES,
      }),
    );
    this.agentFlash = new FlashRotation(this.agentFlashModels);
    this.agentLiteModels = AGENT_LITE_MODELS.map((name) =>
      this.createModel(name, { thinkingLevel: AGENT_THINKING_LEVEL }),
    );
    this.textModels = TEXT_MODELS.map((name) => this.createModel(name));
    this.preciseModels = TEXT_MODELS.map((name) =>
      this.createModel(name, { temperature: 0 }),
    );
  }

  /** Runs the conversation graph for the latest user message, emitting thinking, media and text events. */
  async streamReply(
    request: ConversationRequestDto,
    onEvent: Emit,
  ): Promise<AiReplyDto> {
    const preferenceRefs = new PreferenceRefs(request.preferences);
    const context: TurnContext = {
      request,
      history: this.buildConversationHistory(request.history),
      sharedValues: this.buildSharedValues(request, preferenceRefs),
      tracker: new SeenMediaTracker(),
      preferenceRefs,
    };

    try {
      const state = await this.runGraph(context, onEvent);
      return {
        text: state.text,
        mediaItems: state.mediaItems.length > 0 ? state.mediaItems : null,
        isError: state.isError,
      };
    } catch (error) {
      throw this.mapAgentError(error);
    }
  }

  /** Merges `messages` into `previousSummary` and returns the updated summary text. */
  async summarizeConversation(
    previousSummary: string | null,
    messages: ChatMessage[],
  ): Promise<string> {
    const prompt = fillTemplate(SUMMARY_PROMPT, {
      MAX_WORDS: String(SUMMARY_MAX_WORDS),
      SUMMARY: previousSummary ?? NO_EXISTING_SUMMARY,
      MESSAGES: messages
        .map((message) =>
          message.author === MessageAuthor.USER
            ? `User: ${message.text}`
            : `Assistant: ${formatAssistantMessage(message)}`,
        )
        .join('\n\n'),
    });

    const summary = await this.withModelFallback(
      this.preciseModels,
      async (model) => {
        const response = await model.invoke([new HumanMessage(prompt)], {
          signal: AbortSignal.timeout(PRECISE_CALL_TIMEOUT_MS),
          ...traceConfig('SUMMARY_PROMPT'),
        });
        return getReplyText(response).trim();
      },
    );

    if (!summary) {
      throw new Error('Summary model returned an empty response');
    }

    return summary;
  }

  /** Writes a short English taste profile from the library aggregates and rating trends in `source`. */
  async generateTasteProfile(source: TasteProfileSourceDto): Promise<string> {
    const prompt = fillTemplate(TASTE_PROFILE_PROMPT, {
      MAX_WORDS: String(TASTE_PROFILE_MAX_WORDS),
      DATA: JSON.stringify(source),
    });

    const profile = await this.withModelFallback(
      this.preciseModels,
      async (model) => {
        const response = await model.invoke([new HumanMessage(prompt)], {
          signal: AbortSignal.timeout(PRECISE_CALL_TIMEOUT_MS),
          ...traceConfig('TASTE_PROFILE_PROMPT'),
        });
        return getReplyText(response).trim();
      },
    );

    if (!profile) {
      throw new Error('Taste profile model returned an empty response');
    }

    return profile;
  }

  private async runGraph(
    context: TurnContext,
    onEvent: Emit,
  ): Promise<ConversationStateType> {
    const graph = this.buildGraph(context);
    const stream = await graph.stream(
      {
        trace: [],
        cards: [],
        mediaItems: [],
        text: '',
        isError: false,
        usesThemeOnly: false,
      },
      { streamMode: ['custom', 'values'], ...traceConfig() },
    );

    let finalState: ConversationStateType | undefined;

    for await (const [mode, payload] of stream as AsyncIterable<
      [string, unknown]
    >) {
      if (mode === 'custom') {
        onEvent(payload as AiStreamEvent);
      } else {
        finalState = payload as ConversationStateType;
      }
    }

    if (!finalState) {
      throw new InternalServerErrorException(
        this.i18n.t(TranslationKeys.ERROR_AI_UNEXPECTED_ERROR),
      );
    }

    return finalState;
  }

  private buildGraph(context: TurnContext) {
    const emitter =
      (config: LangGraphRunnableConfig): Emit =>
      (event) =>
        config.writer?.(event);

    return new StateGraph(ConversationState)
      .addNode(GraphNode.ROUTER, () => this.routeNode(context))
      .addNode(GraphNode.CHAT_AGENT, (_state, config) =>
        this.chatAgentNode(context, emitter(config)),
      )
      .addNode(GraphNode.LIBRARY_AGENT, (state, config) =>
        this.cardAgentNode(
          context,
          state.decision,
          CardSource.LIBRARY,
          emitter(config),
        ),
      )
      .addNode(GraphNode.RECOMMEND_AGENT, (state, config) =>
        this.cardAgentNode(
          context,
          state.decision,
          CardSource.RECOMMENDATIONS,
          emitter(config),
        ),
      )
      .addNode(GraphNode.RESOLVE_MEDIA, (state, config) =>
        this.resolveMediaNode(context, state, emitter(config)),
      )
      .addNode(GraphNode.TEXT, (state, config) =>
        this.textNode(context, state, emitter(config)),
      )
      .addEdge(START, GraphNode.ROUTER)
      .addConditionalEdges(
        GraphNode.ROUTER,
        (state) => INTENT_NODES[state.decision.intent],
        [
          GraphNode.CHAT_AGENT,
          GraphNode.LIBRARY_AGENT,
          GraphNode.RECOMMEND_AGENT,
        ],
      )
      .addEdge(GraphNode.CHAT_AGENT, GraphNode.TEXT)
      .addEdge(GraphNode.LIBRARY_AGENT, GraphNode.RESOLVE_MEDIA)
      .addEdge(GraphNode.RECOMMEND_AGENT, GraphNode.RESOLVE_MEDIA)
      .addConditionalEdges(
        GraphNode.RESOLVE_MEDIA,
        (state) => (state.isError ? END : GraphNode.TEXT),
        [GraphNode.TEXT, END],
      )
      .addEdge(GraphNode.TEXT, END)
      .compile();
  }

  private async routeNode(
    context: TurnContext,
  ): Promise<ConversationStateUpdate> {
    const messages = [
      new SystemMessage(ROUTER_PROMPT),
      ...context.history.slice(-ROUTER_HISTORY_MESSAGES),
    ];

    try {
      const decision = await this.withModelFallback(
        this.preciseModels,
        (model) =>
          model
            .withStructuredOutput(routerDecisionSchema, { name: 'route' })
            .invoke(messages, {
              signal: AbortSignal.timeout(PRECISE_CALL_TIMEOUT_MS),
              metadata: { prompt: 'ROUTER_PROMPT' },
            }),
      );
      const parsed = routerDecisionSchema.parse(decision);
      return { decision: { ...parsed, theme: normalizeTheme(parsed.theme) } };
    } catch (error) {
      this.logger.warn(
        `Router failed, falling back to recommendations: ${describeError(error)}`,
      );
      return { decision: DEFAULT_DECISION };
    }
  }

  private async chatAgentNode(
    context: TurnContext,
    emit: Emit,
  ): Promise<ConversationStateUpdate> {
    const tools: ClientTool[] = [
      ...this.tmdbAgentTools
        .createTools(context.tracker)
        .filter((tool) => CHAT_TOOL_NAMES.has(tool.name)),
      ...this.createPreferenceTools(context),
    ];
    const signal = AbortSignal.timeout(AGENT_DEADLINE_MS);
    const agent = this.createResearchAgent(
      tools,
      fillTemplate(CHAT_AGENT_PROMPT, context.sharedValues),
      CHAT_AGENT_MODEL_CALL_LIMIT,
      new Set(),
      signal,
    );

    const { trace, error } = await this.runAgent(
      agent,
      context,
      emit,
      'CHAT_AGENT_PROMPT',
      signal,
    );

    if (error) {
      this.logger.warn(
        'Chat agent failed, continuing with the collected work log',
        error,
      );
    }

    return { trace };
  }

  private async cardAgentNode(
    context: TurnContext,
    decision: RouterDecisionDto,
    source: CardSource,
    emit: Emit,
  ): Promise<ConversationStateUpdate> {
    const { request, tracker } = context;
    const { limit, rule } = resolveCardLimit(decision, source);
    const knownTitles = {
      includeLibraryTitles: decision.includeLibraryTitles,
      previouslyRecommended: request.previouslyRecommended,
    };
    const findLibraryKeys = (tmdbIds: number[]) =>
      this.findLibraryKeys(request.userId, tmdbIds);
    const knownTitlesFilter = new KnownTitlesFilter(
      knownTitles,
      findLibraryKeys,
    );
    const collector = new MediaCardCollector(
      tracker,
      { source, limit, ...knownTitles },
      findLibraryKeys,
    );

    const isLibrary = source === CardSource.LIBRARY;
    const libraryTools = this.libraryAgentTools.createTools(
      request.userId,
      tracker,
    );
    const researchTools: ClientTool[] = isLibrary
      ? libraryTools
      : [
          ...libraryTools.filter((tool) => tool.name !== CHECK_IN_LIBRARY_TOOL),
          ...this.tmdbAgentTools.createTools(tracker, knownTitlesFilter),
        ];
    const { values, usesThemeOnly }: RecommendContext = isLibrary
      ? { values: {}, usesThemeOnly: false }
      : await this.buildRecommendContext(context, decision, knownTitlesFilter);
    const tools: ClientTool[] = [
      ...researchTools,
      ...this.createPreferenceTools(context),
      collector.createTool(),
    ];
    const prompt = fillTemplate(
      isLibrary ? LIBRARY_AGENT_PROMPT : RECOMMEND_AGENT_PROMPT,
      {
        ...context.sharedValues,
        CARD_LIMIT_RULE: rule,
        MODEL_CALL_LIMIT: String(AGENT_MODEL_CALL_LIMIT),
        LIBRARY_TITLES_RULE: decision.includeLibraryTitles
          ? INCLUDE_LIBRARY_TITLES_RULE
          : EXCLUDE_LIBRARY_TITLES_RULE,
        ...values,
      },
    );
    const signal = AbortSignal.timeout(AGENT_DEADLINE_MS);
    const agent = this.createResearchAgent(
      tools,
      prompt,
      AGENT_MODEL_CALL_LIMIT,
      new Set([collector.toolName]),
      signal,
      { toolName: collector.toolName, force: !isLibrary },
    );

    const { trace, error } = await this.runAgent(
      agent,
      context,
      emit,
      isLibrary ? 'LIBRARY_AGENT_PROMPT' : 'RECOMMEND_AGENT_PROMPT',
      signal,
    );
    const cards = collector.cards;

    if (error) {
      if (cards.length === 0) {
        throw toError(error);
      }
      if (isModelCallLimitError(error)) {
        return { trace, cards, usesThemeOnly };
      }
      this.logger.warn(
        'Agent failed after submitting cards, continuing with them',
        error,
      );
    }

    return { trace, cards, usesThemeOnly };
  }

  private async resolveMediaNode(
    context: TurnContext,
    state: ConversationStateType,
    emit: Emit,
  ): Promise<ConversationStateUpdate> {
    if (state.cards.length === 0) {
      return { mediaItems: [] };
    }

    const results = await Promise.allSettled(
      state.cards.map((card) =>
        this.resolveMediaItem(card, context.request.language),
      ),
    );
    const mediaItems = results
      .filter((result) => result.status === 'fulfilled')
      .map((result) => result.value);
    const failedCount = results.length - mediaItems.length;

    if (failedCount > 0) {
      this.logger.warn(
        `Failed to fetch ${failedCount} out of ${results.length} cards`,
      );
    }

    if (mediaItems.length === 0) {
      return {
        mediaItems: [],
        isError: true,
        text: this.i18n.t(TranslationKeys.ERROR_RECOMMENDATIONS_FAILED),
      };
    }

    emit({ type: AiStreamEventType.MEDIA, items: mediaItems });
    return { mediaItems };
  }

  private async textNode(
    context: TurnContext,
    state: ConversationStateType,
    emit: Emit,
  ): Promise<ConversationStateUpdate> {
    const prompt = fillTemplate(TEXT_PROMPT, {
      ...context.sharedValues,
      ...(state.usesThemeOnly
        ? { TASTE_PROFILE_CONTEXT: NO_TASTE_PROFILE_CONTEXT }
        : {}),
      CARDS: this.formatCards(state.mediaItems),
      WORK_LOG: formatWorkLog(state.trace) || EMPTY_WORK_LOG,
    });
    const messages = [new SystemMessage(prompt), ...context.history];
    const emitDelta = (text: string) =>
      emit({ type: AiStreamEventType.DELTA, text });

    let text = '';
    let textError: unknown;

    try {
      text = await this.withModelFallback(this.textModels, (model, name) =>
        this.streamText(model, name, messages, emitDelta),
      );
    } catch (error) {
      textError = error;
    }

    if (text.trim()) {
      return { text: text.trim() };
    }

    if (state.mediaItems.length > 0) {
      if (textError) {
        this.logger.warn(
          'Text step failed after cards were selected, using default text',
          textError,
        );
      }
      const defaultText = this.i18n.t(
        TranslationKeys.CHAT_RECOMMENDATIONS_DEFAULT_TEXT,
      );
      emitDelta(defaultText);
      return { text: defaultText };
    }

    if (textError) {
      throw toError(textError);
    }

    this.logger.error('Text step finished without a reply');
    throw new InternalServerErrorException(
      this.i18n.t(TranslationKeys.ERROR_AI_UNEXPECTED_ERROR),
    );
  }

  private async streamText(
    model: ChatGoogle,
    name: string,
    messages: BaseMessage[],
    emitDelta: (text: string) => void,
  ): Promise<string> {
    let text = '';
    let finishReason: string | undefined;
    const firstChunk = new AbortController();
    const firstChunkTimer = setTimeout(
      () =>
        firstChunk.abort(
          new DOMException(
            `No text within ${TEXT_FIRST_CHUNK_TIMEOUT_MS} ms`,
            'TimeoutError',
          ),
        ),
      TEXT_FIRST_CHUNK_TIMEOUT_MS,
    );

    try {
      const stream = await model.stream(messages, {
        signal: AbortSignal.any([
          AbortSignal.timeout(TEXT_DEADLINE_MS),
          firstChunk.signal,
        ]),
        metadata: { prompt: 'TEXT_PROMPT' },
      });

      for await (const chunk of stream) {
        clearTimeout(firstChunkTimer);
        finishReason = getFinishReason(chunk) ?? finishReason;
        const delta = getReplyText(chunk);
        if (delta) {
          text += delta;
          emitDelta(delta);
        }
      }
    } catch (error) {
      if (firstChunk.signal.aborted) {
        this.logger.warn(
          `${name} sent no text within ${TEXT_FIRST_CHUNK_TIMEOUT_MS} ms, trying the next model`,
        );
      }
      if (!text) {
        throw error;
      }
      this.logger.warn(
        'Text stream interrupted, keeping the partial reply',
        error,
      );
    } finally {
      clearTimeout(firstChunkTimer);
    }

    if (finishReason && finishReason !== COMPLETE_FINISH_REASON) {
      this.logger.warn(
        `Text from ${name} ended with ${finishReason} after ${text.length} chars`,
      );
    }

    return text;
  }

  private createPreferenceTools(context: TurnContext): ClientTool[] {
    return this.preferenceAgentTools.createTools(
      context.request.userId,
      context.preferenceRefs,
    );
  }

  private createResearchAgent(
    tools: ClientTool[],
    systemPrompt: string,
    modelCallLimit: number,
    uncachedTools: ReadonlySet<string>,
    signal: AbortSignal,
    finalStep?: Omit<FinalStepOptions, 'step' | 'finalAfterMs'>,
  ): ResearchAgent {
    const middleware: AnyAgentMiddleware[] = [
      ...(finalStep ? [createSubmitFinishMiddleware(finalStep.toolName)] : []),
      modelCallLimitMiddleware({
        runLimit: modelCallLimit,
        exitBehavior: 'error',
      }),
      ...(finalStep
        ? [
            createFinalStepMiddleware({
              ...finalStep,
              step: modelCallLimit,
              finalAfterMs: AGENT_FINAL_STEP_AFTER_MS,
            }),
          ]
        : []),
      toolCallLimitMiddleware({
        runLimit: AGENT_TOOL_CALL_LIMIT,
        exitBehavior: 'continue',
      }),
      createDuplicateToolCallMiddleware(uncachedTools),
      createModelFallbackMiddleware({
        flash: this.agentFlash,
        lite: this.agentLiteModels,
        quota: this.quota,
        callTimeoutMs: AGENT_CALL_TIMEOUT_MS,
        signal,
      }),
    ];

    return createAgent({
      model: this.agentFlashModels[0].model,
      tools,
      systemPrompt,
      middleware,
      signal,
    }) as unknown as ResearchAgent;
  }

  private async runAgent(
    agent: ResearchAgent,
    context: TurnContext,
    emit: Emit,
    promptName: string,
    signal: AbortSignal,
  ): Promise<AgentRun> {
    const inputCount = context.history.length;
    let messages: BaseMessage[] = context.history;

    try {
      const stream = await agent
        .withConfig({ metadata: { prompt: promptName } })
        .stream(
          { messages: context.history },
          {
            streamMode: 'values',
            signal,
            recursionLimit: AGENT_RECURSION_LIMIT,
          },
        );

      for await (const chunk of stream as AsyncIterable<{
        messages: BaseMessage[];
      }>) {
        const emitted = messages.length;
        messages = chunk.messages;
        messages.slice(Math.max(emitted, inputCount)).forEach((message) => {
          const thought = getThoughtText(message).trim();
          if (thought) {
            emit({ type: AiStreamEventType.THINKING, text: thought });
          }
        });
      }

      return { trace: messages.slice(inputCount) };
    } catch (error) {
      return { trace: messages.slice(inputCount), error };
    }
  }

  private async withModelFallback<T>(
    models: ModelOption<ChatGoogle>[],
    run: (model: ChatGoogle, name: string) => Promise<T>,
  ): Promise<T> {
    return runWithModelFallback(models, run, this.quota);
  }

  private createModel(
    name: string,
    options: {
      temperature?: number;
      thinkingLevel?: string;
      retries?: number;
    } = {},
  ): ModelOption<ChatGoogle> {
    const model = new ChatGoogle({
      model: name,
      apiKey: this.config.apiKey,
      temperature: options.temperature ?? 0.7,
      topP: 0.8,
      topK: 40,
      maxRetries: 0,
      ...(options.thinkingLevel !== undefined
        ? { thinkingLevel: options.thinkingLevel }
        : {}),
    });
    return { name, model, retries: options.retries };
  }

  private async findLibraryKeys(
    userId: string,
    tmdbIds: number[],
  ): Promise<Set<string>> {
    const items = await this.libraryToolsService.checkInLibrary(userId, {
      tmdbIds,
    });

    return new Set(
      items
        .filter((item) => item.tmdbId !== null)
        .map((item) => toMediaKey(item.type, item.tmdbId!)),
    );
  }

  private async resolveMediaItem(
    card: MediaCardDto,
    language: Language,
  ): Promise<MediaItemRecommendation> {
    const { tmdbId, type, reason, inLibrary } = card;
    const extra = { ...(reason ? { reason } : {}), inLibrary };

    if (type === MediaType.MOVIE) {
      const movie = await this.tmdbService.movieDetails(tmdbId, language);
      return {
        type,
        id: movie.id,
        title: movie.title,
        posterPath: movie.posterPath,
        ...extra,
      };
    }

    const tvShow = await this.tmdbService.getTVShowDetails(tmdbId, language);
    return {
      type,
      id: tvShow.id,
      title: tvShow.name,
      posterPath: tvShow.posterPath,
      ...extra,
    };
  }

  private formatCards(items: MediaItemRecommendation[]): string {
    if (items.length === 0) {
      return NO_CARDS;
    }

    return items
      .map((item) =>
        [
          `- ${item.title}${item.inLibrary ? " (already in the user's lists)" : ''}`,
          item.reason,
        ]
          .filter(Boolean)
          .join(' — '),
      )
      .join('\n');
  }

  private mapAgentError(error: unknown): HttpException {
    if (error instanceof HttpException) {
      return error;
    }

    const name = error instanceof Error ? error.name : undefined;
    const message = error instanceof Error ? error.message : '';
    const status = getStatusCode(error);

    if (isDailyQuotaError(error)) {
      this.logger.warn('Daily quota exhausted for every model');
      return new HttpException(
        this.i18n.t(TranslationKeys.ERROR_AI_DAILY_QUOTA),
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    if (isModelCallLimitError(error)) {
      this.logger.warn('Agent ran out of model calls without submitting cards');
      return new InternalServerErrorException(
        this.i18n.t(TranslationKeys.ERROR_AI_STEP_LIMIT),
      );
    }

    if (name === 'PromptBlockedError') {
      this.logger.warn('Request blocked by safety filters');
      return new BadRequestException(
        this.i18n.t(TranslationKeys.ERROR_AI_SAFETY_BLOCK),
      );
    }

    if (name && ABORT_ERROR_NAMES.has(name)) {
      this.logger.error('Model call timed out');
      return new ServiceUnavailableException(
        this.i18n.t(TranslationKeys.ERROR_AI_SERVICE_UNAVAILABLE),
      );
    }

    if (status === HttpStatus.TOO_MANY_REQUESTS) {
      this.logger.warn('Rate limit exceeded');
      return new HttpException(
        this.i18n.t(TranslationKeys.ERROR_AI_RATE_LIMIT),
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    if (status === HttpStatus.BAD_REQUEST) {
      if (message.toLowerCase().includes('safety')) {
        this.logger.warn('Request blocked by safety filters');
        return new BadRequestException(
          this.i18n.t(TranslationKeys.ERROR_AI_SAFETY_BLOCK),
        );
      }
      this.logger.error('Bad request', message);
      return new InternalServerErrorException(
        this.i18n.t(TranslationKeys.ERROR_AI_SERVICE_UNAVAILABLE),
      );
    }

    if (status === HttpStatus.UNAUTHORIZED || status === HttpStatus.FORBIDDEN) {
      this.logger.error(`Auth error (${status}) — check GEMINI_API_KEY`);
      return new InternalServerErrorException(
        this.i18n.t(TranslationKeys.ERROR_AI_SERVICE_UNAVAILABLE),
      );
    }

    if (
      status === HttpStatus.INTERNAL_SERVER_ERROR ||
      status === HttpStatus.SERVICE_UNAVAILABLE
    ) {
      this.logger.error(`Server error (${status})`);
      return new ServiceUnavailableException(
        this.i18n.t(TranslationKeys.ERROR_AI_SERVICE_UNAVAILABLE),
      );
    }

    this.logger.error(
      `Unexpected agent error: ${describeError(error)}`,
      errorStack(error),
    );
    return new InternalServerErrorException(
      this.i18n.t(TranslationKeys.ERROR_AI_UNEXPECTED_ERROR),
    );
  }

  private buildSharedValues(
    request: ConversationRequestDto,
    preferenceRefs: PreferenceRefs,
  ): Record<string, string> {
    const { lists: userLists, summary, tasteProfile } = request;
    const totalItems = userLists.reduce((sum, l) => sum + l.totalItems, 0);

    const listsContext =
      userLists.length > 0
        ? fillTemplate(LISTS_CONTEXT, {
            LISTS_COUNT: userLists.length.toString(),
            TOTAL_ITEMS: totalItems.toString(),
            LISTS_NAMES: userLists
              .map(
                (l) =>
                  `- "${this.sanitizeText(l.name, MAX_LIST_NAME_LENGTH)}" (${l.totalItems} items)`,
              )
              .join('\n'),
          })
        : NO_LISTS_CONTEXT;

    return {
      LISTS_CONTEXT: listsContext,
      CURRENT_DATE: new Date().toISOString().split('T')[0],
      SUMMARY_CONTEXT: summary
        ? fillTemplate(SUMMARY_CONTEXT, { SUMMARY: summary })
        : NO_SUMMARY_CONTEXT,
      TASTE_PROFILE_CONTEXT: tasteProfile
        ? fillTemplate(TASTE_PROFILE_CONTEXT, {
            GENERATED_AT: tasteProfile.generatedAt.toISOString().split('T')[0],
            PROFILE: tasteProfile.text,
          })
        : NO_TASTE_PROFILE_CONTEXT,
      PREFERENCES_CONTEXT: this.formatPreferences(preferenceRefs),
    };
  }

  /** Builds the taste values of the recommend prompt: theme data alone when the user has enough titles on the theme, otherwise with the general taste data. */
  private async buildRecommendContext(
    { request: { userId }, tracker }: TurnContext,
    { theme }: RouterDecisionDto,
    knownTitles: KnownTitlesFilter,
  ): Promise<RecommendContext> {
    if (!theme) {
      return {
        values: {
          SEARCH_RULES: TASTE_SEARCH_RULES,
          TASTE_DIGEST_CONTEXT: await this.buildTasteDigestContext(userId),
        },
        usesThemeOnly: false,
      };
    }

    const titles = await this.libraryToolsService.getThemeTitles(userId, theme);
    const candidates = await this.themeCandidates.findCandidates(
      theme,
      titles,
      knownTitles,
    );
    candidates.forEach(({ type, tmdbId }) => tracker.add(type, tmdbId));

    const digest = formatThemeDigest(theme, titles);
    const themeContext = [
      digest && fillTemplate(THEME_DIGEST_CONTEXT, { THEME_DIGEST: digest }),
      candidates.length > 0 &&
        fillTemplate(THEME_CANDIDATES_CONTEXT, {
          THEME_CANDIDATES: formatThemeCandidates(candidates),
        }),
    ]
      .filter(Boolean)
      .join('\n\n');

    if (titles.length >= THEME_MIN_TITLES) {
      return {
        values: {
          SEARCH_RULES: THEME_SEARCH_RULES,
          TASTE_DIGEST_CONTEXT: themeContext,
          TASTE_PROFILE_CONTEXT: NO_TASTE_PROFILE_CONTEXT,
        },
        usesThemeOnly: true,
      };
    }

    return {
      values: {
        SEARCH_RULES: THEME_SEARCH_RULES,
        TASTE_DIGEST_CONTEXT: [
          themeContext,
          await this.buildTasteDigestContext(userId),
        ]
          .filter(Boolean)
          .join('\n\n'),
      },
      usesThemeOnly: false,
    };
  }

  private async buildTasteDigestContext(userId: string): Promise<string> {
    const digest = formatTasteDigest(
      await this.libraryToolsService.getTasteData(userId, TASTE_DATA_LIMITS),
    );

    return digest
      ? fillTemplate(TASTE_DIGEST_CONTEXT, { TASTE_DIGEST: digest })
      : NO_TASTE_DIGEST_CONTEXT;
  }

  private formatPreferences(preferenceRefs: PreferenceRefs): string {
    const entries = preferenceRefs.entries;

    if (entries.length === 0) {
      return NO_PREFERENCES_CONTEXT;
    }

    return fillTemplate(PREFERENCES_CONTEXT, {
      PREFERENCES: entries
        .map(
          ({ ref, text }) =>
            `- [${ref}] ${this.sanitizeText(text, MAX_PREFERENCE_LENGTH)}`,
        )
        .join('\n'),
    });
  }

  private sanitizeText(text: string, maxLength: number): string {
    return text
      .replace(/["\p{Cc}]/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, maxLength);
  }

  private buildConversationHistory(chatHistory: ChatMessage[]): BaseMessage[] {
    return chatHistory.map((message) =>
      message.author === MessageAuthor.USER
        ? new HumanMessage(message.text)
        : new AIMessage(formatAssistantMessage(message)),
    );
  }
}
