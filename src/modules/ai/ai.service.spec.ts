import {
  AIMessage,
  AIMessageChunk,
  BaseMessage,
  HumanMessage,
  SystemMessage,
  ToolMessage,
} from '@langchain/core/messages';
import type { StructuredToolInterface } from '@langchain/core/tools';
import { ChatGoogle } from '@langchain/google';
import {
  BadRequestException,
  HttpStatus,
  InternalServerErrorException,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import {
  createAgent,
  modelCallLimitMiddleware,
  toolCallLimitMiddleware,
} from 'langchain';

import { geminiConfig } from 'src/config';
import { TranslationKeys } from 'src/const/translations/keys';
import {
  ChatMessage,
  Language,
  MediaType,
  MessageAuthor,
  UserPreference,
} from 'src/entities';

import { TasteData } from '../list/dto';
import { LibraryToolsService } from '../list/library-tools.service';
import { TmdbService } from '../tmdb/tmdb.service';
import { TranslationService } from '../translation/translation.service';

import { AiService } from './ai.service';
import * as constants from './const/const';
import {
  AGENT_FLASH_MODELS,
  AGENT_LITE_MODELS,
  AGENT_THINKING_LEVEL,
  ChatIntent,
  DEFAULT_CARD_LIMIT,
  MAX_CARD_LIMIT,
  TASTE_DATA_LIMITS,
  TEXT_MODELS,
  THEME_MIN_TITLES,
} from './const/const';
import { AiStreamEventType } from './dto/ai-stream-event.dto';
import { ConversationRequestDto } from './dto/conversation-request.dto';
import { RouterDecisionDto } from './dto/router-decision.dto';
import { DailyQuotaExhaustedError } from './models/model-errors';
import { LibraryAgentToolsService } from './tools/library-agent-tools.service';
import { PreferenceAgentToolsService } from './tools/preference-agent-tools.service';
import { PreferenceRefs } from './tools/preference-refs';
import { SeenMediaTracker } from './tools/seen-media-tracker';
import { ThemeCandidatesService } from './tools/theme-candidates.service';
import { TmdbAgentToolsService } from './tools/tmdb-agent-tools.service';

jest.mock('@langchain/google', () => ({
  ChatGoogle: jest.fn().mockImplementation((params) => ({
    params,
    invoke: jest.fn(),
    stream: jest.fn(),
    withStructuredOutput: jest.fn(),
  })),
}));

const AGENT_MODELS = [...AGENT_FLASH_MODELS, ...AGENT_LITE_MODELS];

jest.mock('langchain', () => ({
  ...jest.requireActual<object>('langchain'),
  createAgent: jest.fn(),
  modelCallLimitMiddleware: jest.fn(() => 'limit'),
  toolCallLimitMiddleware: jest.fn(() => 'toolLimit'),
}));

type FakeModel = {
  params: Record<string, unknown>;
  invoke: jest.Mock;
  stream: jest.Mock;
  withStructuredOutput: jest.Mock;
};

type AgentParams = {
  tools: StructuredToolInterface[];
  systemPrompt: string;
  middleware: unknown[];
};

enum ModelIndex {
  AGENT,
  TEXT,
  TEXT_FALLBACK,
  TEXT_LAST,
  PRECISE,
  PRECISE_FALLBACK,
  PRECISE_LAST,
}

async function* iterate<T>(items: T[]) {
  for (const item of items) {
    yield item;
  }
}

const toolNamed = (name: string) =>
  ({ name, invoke: jest.fn() }) as unknown as StructuredToolInterface;

const decision = (
  overrides: Partial<RouterDecisionDto> = {},
): RouterDecisionDto => ({
  intent: ChatIntent.RECOMMEND,
  includeLibraryTitles: false,
  requestedCount: null,
  wantsAll: false,
  theme: null,
  ...overrides,
});

const EMPTY_TASTE_DATA: TasteData = {
  averageRating: null,
  favoriteTitles: [],
  genres: [],
  keywords: [],
  directors: [],
};

describe('AiService', () => {
  let service: AiService;
  let tracker: SeenMediaTracker;
  let agentStream: jest.Mock;
  let routerInvoke: jest.Mock;
  let onEvent: jest.Mock;
  let libraryToolsService: {
    checkInLibrary: jest.Mock;
    getTasteData: jest.Mock;
    getThemeTitles: jest.Mock;
  };
  let tmdbService: { movieDetails: jest.Mock; getTVShowDetails: jest.Mock };
  let preferenceTools: { createTools: jest.Mock };
  let themeCandidates: { findCandidates: jest.Mock };

  const model = (index: ModelIndex) =>
    (ChatGoogle as unknown as jest.Mock).mock.results[
      index === ModelIndex.AGENT ? 0 : index - 1 + AGENT_MODELS.length
    ].value as FakeModel;

  const agentParams = () =>
    (createAgent as jest.Mock).mock.calls[0][0] as AgentParams;

  const agentTool = (name: string) =>
    agentParams().tools.find((tool) => tool.name === name)!;

  const textPrompt = () =>
    (
      (model(ModelIndex.TEXT).stream.mock.calls[0][0] as BaseMessage[])[0]
        .content as string
    ).toString();

  const emittedEvents = () =>
    onEvent.mock.calls.map((call: unknown[]) => call[0]);

  const baseRequest = (
    overrides: Partial<ConversationRequestDto> = {},
  ): ConversationRequestDto => ({
    userId: 'user-1',
    language: Language.UKRAINIAN,
    lists: [{ name: 'Watchlist', totalItems: 5 }],
    summary: null,
    tasteProfile: null,
    preferences: [],
    history: [
      {
        author: MessageAuthor.USER,
        text: 'Recommend something',
      } as ChatMessage,
    ],
    previouslyRecommended: new Set(),
    ...overrides,
  });

  const routerOutput = ({ theme, ...value }: RouterDecisionDto) => ({
    ...value,
    theme: {
      keywords: theme?.keywords ?? [],
      genres: theme?.genres ?? [],
      country: theme?.country ?? '',
    },
  });

  const route = (value: RouterDecisionDto) =>
    routerInvoke.mockResolvedValue(routerOutput(value));

  const streamText = (...chunks: string[]) =>
    model(ModelIndex.TEXT).stream.mockResolvedValue(
      iterate(chunks.map((chunk) => new AIMessageChunk(chunk))),
    );

  const agentRun = (
    run: (input: BaseMessage[]) => Promise<BaseMessage[]> | BaseMessage[],
  ) =>
    agentStream.mockImplementation(
      async ({ messages }: { messages: BaseMessage[] }) => {
        const added = await run(messages);
        return iterate([{ messages }, { messages: [...messages, ...added] }]);
      },
    );

  const submitDuringRun = (
    toolName: string,
    items: { tmdbId: number; type: MediaType; reason?: string }[],
  ) =>
    agentRun(async () => {
      items.forEach((item) => tracker.add(item.type, item.tmdbId));
      const result = await agentTool(toolName).invoke({ items });
      return [
        new AIMessage({
          content: [
            { type: 'text', text: 'Looking for classics', thought: true },
          ],
          tool_calls: [{ id: 'call-1', name: toolName, args: { items } }],
        }),
        new ToolMessage({
          content: result as string,
          tool_call_id: 'call-1',
          name: toolName,
        }),
        new AIMessage('Classic sci-fi picks'),
      ];
    });

  beforeEach(async () => {
    agentStream = jest.fn();
    routerInvoke = jest.fn();
    onEvent = jest.fn();
    const agent = { stream: agentStream, withConfig: () => agent };
    (createAgent as jest.Mock).mockReturnValue(agent);
    libraryToolsService = {
      checkInLibrary: jest.fn().mockResolvedValue([]),
      getTasteData: jest.fn().mockResolvedValue(EMPTY_TASTE_DATA),
      getThemeTitles: jest.fn().mockResolvedValue([]),
    };
    tmdbService = {
      movieDetails: jest.fn().mockResolvedValue({
        id: 603,
        title: 'Матриця',
        posterPath: '/matrix.jpg',
      }),
      getTVShowDetails: jest.fn().mockResolvedValue({
        id: 1399,
        name: 'Гра престолів',
        posterPath: null,
      }),
    };

    themeCandidates = { findCandidates: jest.fn().mockResolvedValue([]) };
    preferenceTools = {
      createTools: jest.fn(() => [
        toolNamed('remember_preference'),
        toolNamed('forget_preference'),
      ]),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AiService,
        { provide: PreferenceAgentToolsService, useValue: preferenceTools },
        { provide: ThemeCandidatesService, useValue: themeCandidates },
        { provide: geminiConfig.KEY, useValue: { apiKey: 'test-key' } },
        {
          provide: TranslationService,
          useValue: { t: jest.fn((key: string) => key) },
        },
        {
          provide: TmdbAgentToolsService,
          useValue: {
            createTools: jest.fn((seen: SeenMediaTracker) => {
              tracker = seen;
              return [
                toolNamed('search_title'),
                toolNamed('get_details'),
                toolNamed('discover'),
              ];
            }),
          },
        },
        {
          provide: LibraryAgentToolsService,
          useValue: {
            createTools: jest.fn((_userId: string, seen: SeenMediaTracker) => {
              tracker = seen;
              return [toolNamed('query_library')];
            }),
          },
        },
        { provide: LibraryToolsService, useValue: libraryToolsService },
        { provide: TmdbService, useValue: tmdbService },
      ],
    }).compile();

    service = module.get(AiService);
    model(ModelIndex.PRECISE).withStructuredOutput.mockReturnValue({
      invoke: routerInvoke,
    });
    route(decision());
    streamText('Here you ', 'go');
    agentRun(() => [new AIMessage('Nothing found')]);
  });

  afterEach(() => {
    jest.clearAllMocks();
    jest.restoreAllMocks();
  });

  it('should create agent, text and precise models with the configured key', () => {
    const params = (first: number, count: number) =>
      Array.from(
        { length: count },
        (_, offset) =>
          (
            (ChatGoogle as unknown as jest.Mock).mock.results[first + offset]
              .value as FakeModel
          ).params,
      );

    expect(params(0, AGENT_MODELS.length)).toEqual(
      AGENT_MODELS.map((name): unknown =>
        expect.objectContaining({
          model: name,
          apiKey: 'test-key',
          maxRetries: 0,
          thinkingLevel: AGENT_THINKING_LEVEL,
        }),
      ),
    );
    expect(params(AGENT_MODELS.length, TEXT_MODELS.length)).toEqual(
      TEXT_MODELS.map((name): unknown =>
        expect.objectContaining({ model: name }),
      ),
    );
    expect(model(ModelIndex.TEXT).params).not.toHaveProperty('thinkingLevel');
    expect(
      params(AGENT_MODELS.length + TEXT_MODELS.length, TEXT_MODELS.length),
    ).toEqual(
      TEXT_MODELS.map((name): unknown =>
        expect.objectContaining({ model: name, temperature: 0 }),
      ),
    );
  });

  it('should build agents with submit finish, call limits, duplicate-call protection and model fallback', async () => {
    await service.streamReply(baseRequest(), onEvent);

    const { middleware } = agentParams();
    expect(middleware[0]).toMatchObject({ name: 'SubmitFinishMiddleware' });
    expect(middleware[1]).toBe('limit');
    expect(middleware[2]).toMatchObject({ name: 'FinalStepMiddleware' });
    expect(middleware[3]).toBe('toolLimit');
    expect(middleware[4]).toMatchObject({
      name: 'DuplicateToolCallMiddleware',
    });
    expect(middleware[5]).toMatchObject({ name: 'ModelFallbackMiddleware' });
    expect(middleware).toHaveLength(6);
    expect(
      (createAgent as jest.Mock).mock.calls[0][0] as { model: FakeModel },
    ).toMatchObject({ model: model(ModelIndex.AGENT) });
    const { signal } = (createAgent as jest.Mock).mock.calls[0][0] as {
      signal: AbortSignal;
    };
    expect(signal).toBeInstanceOf(AbortSignal);
    expect(agentStream).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ signal }),
    );
    expect(toolCallLimitMiddleware).toHaveBeenCalledWith(
      expect.objectContaining({ exitBehavior: 'continue' }),
    );
    expect(modelCallLimitMiddleware).toHaveBeenCalledWith(
      expect.objectContaining({ exitBehavior: 'error' }),
    );
  });

  it('should skip a model with exhausted daily quota in every later call', async () => {
    const quotaError = Object.assign(
      new Error('Generate content requests per day limit exceeded'),
      { statusCode: HttpStatus.TOO_MANY_REQUESTS },
    );
    routerInvoke.mockRejectedValue(quotaError);
    model(ModelIndex.PRECISE_FALLBACK).withStructuredOutput.mockReturnValue({
      invoke: jest
        .fn()
        .mockResolvedValue(routerOutput(decision({ intent: ChatIntent.CHAT }))),
    });
    model(ModelIndex.PRECISE_FALLBACK).invoke.mockResolvedValue(
      new AIMessage('Summary'),
    );
    model(ModelIndex.TEXT_FALLBACK).stream.mockResolvedValue(
      iterate([new AIMessageChunk('Reply')]),
    );

    const reply = await service.streamReply(baseRequest(), onEvent);
    const summary = await service.summarizeConversation(null, []);

    expect(routerInvoke).toHaveBeenCalledTimes(1);
    expect(model(ModelIndex.TEXT).stream).not.toHaveBeenCalled();
    expect(model(ModelIndex.PRECISE).invoke).not.toHaveBeenCalled();
    expect(reply.text).toBe('Reply');
    expect(summary).toBe('Summary');
  });

  describe('router', () => {
    it('should send the router prompt and the latest messages to the precise model', async () => {
      await service.streamReply(baseRequest(), onEvent);

      const [messages] = routerInvoke.mock.calls[0] as [BaseMessage[]];
      expect(messages[0]).toBeInstanceOf(SystemMessage);
      expect(messages[0].content).toContain('INTENTS:');
      expect(messages.at(-1)!.text).toBe('Recommend something');
    });

    it('should fall back to recommendations when the router fails', async () => {
      routerInvoke.mockRejectedValue(new Error('broken'));

      await service.streamReply(baseRequest(), onEvent);

      expect(agentParams().tools.map((tool) => tool.name)).toContain(
        'submit_recommendations',
      );
    });

    it('should try the fallback precise model when the primary one sends no response in time', async () => {
      jest.replaceProperty(constants, 'PRECISE_CALL_TIMEOUT_MS', 10);
      routerInvoke.mockImplementation(
        (_messages: unknown, { signal }: { signal: AbortSignal }) =>
          new Promise((_resolve, reject) =>
            signal.addEventListener('abort', () =>
              reject(signal.reason as Error),
            ),
          ),
      );
      const fallbackInvoke = jest
        .fn()
        .mockResolvedValue(routerOutput(decision({ intent: ChatIntent.CHAT })));
      model(ModelIndex.PRECISE_FALLBACK).withStructuredOutput.mockReturnValue({
        invoke: fallbackInvoke,
      });

      await service.streamReply(baseRequest(), onEvent);

      expect(fallbackInvoke).toHaveBeenCalledTimes(1);
    });

    it('should try the fallback precise model when the primary one fails', async () => {
      routerInvoke.mockRejectedValue(
        Object.assign(new Error('bad'), { statusCode: HttpStatus.BAD_REQUEST }),
      );
      const fallbackInvoke = jest
        .fn()
        .mockResolvedValue(routerOutput(decision({ intent: ChatIntent.CHAT })));
      model(ModelIndex.PRECISE_FALLBACK).withStructuredOutput.mockReturnValue({
        invoke: fallbackInvoke,
      });

      await service.streamReply(baseRequest(), onEvent);

      expect(fallbackInvoke).toHaveBeenCalled();
      expect(agentParams().tools.map((tool) => tool.name)).toEqual([
        'search_title',
        'get_details',
        'remember_preference',
        'forget_preference',
      ]);
    });
  });

  describe('chat intent', () => {
    beforeEach(() => route(decision({ intent: ChatIntent.CHAT })));

    it('should give the chat agent only lookup tools and stream the text reply', async () => {
      const result = await service.streamReply(baseRequest(), onEvent);

      expect(agentParams().tools.map((tool) => tool.name)).toEqual([
        'search_title',
        'get_details',
        'remember_preference',
        'forget_preference',
      ]);
      expect(emittedEvents()).toEqual([
        { type: AiStreamEventType.DELTA, text: 'Here you ' },
        { type: AiStreamEventType.DELTA, text: 'go' },
      ]);
      expect(result).toEqual({
        text: 'Here you go',
        mediaItems: null,
        isError: false,
      });
    });

    it('should continue to the text step when the chat agent fails', async () => {
      agentStream.mockRejectedValue(new Error('limit'));

      const result = await service.streamReply(baseRequest(), onEvent);

      expect(result.text).toBe('Here you go');
    });
  });

  describe('recommend intent', () => {
    it('should emit thinking, media and text events and return the cards', async () => {
      submitDuringRun('submit_recommendations', [
        { tmdbId: 603, type: MediaType.MOVIE, reason: 'Classic' },
      ]);

      const result = await service.streamReply(baseRequest(), onEvent);

      const mediaItem = {
        type: MediaType.MOVIE,
        id: 603,
        title: 'Матриця',
        posterPath: '/matrix.jpg',
        reason: 'Classic',
        inLibrary: false,
      };
      expect(emittedEvents()).toEqual([
        { type: AiStreamEventType.THINKING, text: 'Looking for classics' },
        { type: AiStreamEventType.MEDIA, items: [mediaItem] },
        { type: AiStreamEventType.DELTA, text: 'Here you ' },
        { type: AiStreamEventType.DELTA, text: 'go' },
      ]);
      expect(result).toEqual({
        text: 'Here you go',
        mediaItems: [mediaItem],
        isError: false,
      });
      expect(tmdbService.movieDetails).toHaveBeenCalledWith(
        603,
        Language.UKRAINIAN,
      );
      expect(libraryToolsService.checkInLibrary).toHaveBeenCalledWith(
        'user-1',
        {
          tmdbIds: [603],
        },
      );
    });

    it('should pass the cards and the work log to the text step', async () => {
      submitDuringRun('submit_recommendations', [
        { tmdbId: 603, type: MediaType.MOVIE, reason: 'Classic' },
      ]);

      await service.streamReply(baseRequest(), onEvent);

      const prompt = textPrompt();
      expect(prompt).toContain('- Матриця — Classic');
      expect(prompt).toContain('<cards>\n- Матриця — Classic\n</cards>');
      expect(prompt).not.toContain('CARDS:');
      expect(prompt).not.toContain('new for the user');
      expect(prompt).not.toContain('TMDB id');
      expect(prompt).toContain('Reasoning: Looking for classics');
      expect(prompt).toContain('Called submit_recommendations(');
      expect(prompt).toContain('Result of submit_recommendations:');
      expect(prompt).toContain('Agent note: Classic sci-fi picks');
    });

    it('should reject library titles by default', async () => {
      libraryToolsService.checkInLibrary.mockResolvedValue([
        { tmdbId: 603, type: MediaType.MOVIE },
      ]);
      submitDuringRun('submit_recommendations', [
        { tmdbId: 603, type: MediaType.MOVIE, reason: 'Classic' },
      ]);

      const result = await service.streamReply(baseRequest(), onEvent);

      expect(result.mediaItems).toBeNull();
      expect(agentParams().systemPrompt).toContain(
        "Do not recommend titles already in the user's lists",
      );
    });

    it('should accept library titles marked as in library when the user allows them', async () => {
      route(decision({ includeLibraryTitles: true }));
      libraryToolsService.checkInLibrary.mockResolvedValue([
        { tmdbId: 603, type: MediaType.MOVIE },
      ]);
      submitDuringRun('submit_recommendations', [
        { tmdbId: 603, type: MediaType.MOVIE, reason: 'Classic' },
      ]);

      const result = await service.streamReply(baseRequest(), onEvent);

      expect(result.mediaItems).toEqual([
        expect.objectContaining({ id: 603, inLibrary: true }),
      ]);
      expect(agentParams().systemPrompt).toContain(
        'The user allowed titles from their own lists',
      );
    });

    it('should reject titles recommended earlier', async () => {
      submitDuringRun('submit_recommendations', [
        { tmdbId: 603, type: MediaType.MOVIE, reason: 'Classic' },
      ]);

      const result = await service.streamReply(
        baseRequest({ previouslyRecommended: new Set(['movie:603']) }),
        onEvent,
      );

      expect(result.mediaItems).toBeNull();
    });

    it.each([
      [decision(), DEFAULT_CARD_LIMIT, 'Submit 3-7 items'],
      [
        decision({ requestedCount: 10 }),
        10,
        'The user asked for 10 titles: submit exactly 10',
      ],
      [
        decision({ requestedCount: 500 }),
        MAX_CARD_LIMIT,
        `The user asked for ${MAX_CARD_LIMIT} titles`,
      ],
      [
        decision({ wantsAll: true }),
        MAX_CARD_LIMIT,
        `submit all of them, up to ${MAX_CARD_LIMIT}`,
      ],
    ])(
      'should apply the card limit from the router decision (%#)',
      async (routerDecision, limit, rule) => {
        route(routerDecision);

        await service.streamReply(baseRequest(), onEvent);

        expect(agentParams().systemPrompt).toContain(rule);
        expect(agentTool('submit_recommendations').description).toContain(
          `Max ${limit} accepted items`,
        );
      },
    );

    it('should continue with submitted cards when the agent fails afterwards', async () => {
      agentStream.mockImplementation(async () => {
        tracker.add(MediaType.MOVIE, 603);
        await agentTool('submit_recommendations').invoke({
          items: [{ tmdbId: 603, type: MediaType.MOVIE, reason: 'Classic' }],
        });
        throw new Error('Model call limits exceeded');
      });

      const result = await service.streamReply(baseRequest(), onEvent);

      expect(result.mediaItems).toHaveLength(1);
      expect(result.text).toBe('Here you go');
    });

    it('should return an error reply without a text step when no card can be resolved', async () => {
      tmdbService.movieDetails.mockRejectedValue(new Error('Not found'));
      submitDuringRun('submit_recommendations', [
        { tmdbId: 603, type: MediaType.MOVIE, reason: 'Classic' },
      ]);

      const result = await service.streamReply(baseRequest(), onEvent);

      expect(result).toEqual({
        text: TranslationKeys.ERROR_RECOMMENDATIONS_FAILED,
        mediaItems: null,
        isError: true,
      });
      expect(model(ModelIndex.TEXT).stream).not.toHaveBeenCalled();
    });

    it('should use the default text when the text step fails after cards were selected', async () => {
      submitDuringRun('submit_recommendations', [
        { tmdbId: 603, type: MediaType.MOVIE, reason: 'Classic' },
      ]);
      const error = Object.assign(new Error('bad'), {
        statusCode: HttpStatus.BAD_REQUEST,
      });
      model(ModelIndex.TEXT).stream.mockRejectedValue(error);
      model(ModelIndex.TEXT_FALLBACK).stream.mockRejectedValue(error);
      model(ModelIndex.TEXT_LAST).stream.mockRejectedValue(error);

      const result = await service.streamReply(baseRequest(), onEvent);

      expect(result.text).toBe(
        TranslationKeys.CHAT_RECOMMENDATIONS_DEFAULT_TEXT,
      );
      expect(onEvent).toHaveBeenLastCalledWith({
        type: AiStreamEventType.DELTA,
        text: TranslationKeys.CHAT_RECOMMENDATIONS_DEFAULT_TEXT,
      });
    });

    it('should switch to the next text model when no chunk arrives in time', async () => {
      jest.replaceProperty(constants, 'TEXT_FIRST_CHUNK_TIMEOUT_MS', 10);
      submitDuringRun('submit_recommendations', [
        { tmdbId: 603, type: MediaType.MOVIE, reason: 'Classic' },
      ]);
      model(ModelIndex.TEXT).stream.mockImplementation(
        (_messages: unknown, { signal }: { signal: AbortSignal }) =>
          new Promise((_resolve, reject) =>
            signal.addEventListener('abort', () =>
              reject(signal.reason as Error),
            ),
          ),
      );
      model(ModelIndex.TEXT_FALLBACK).stream.mockResolvedValue(
        iterate([new AIMessageChunk('Fallback reply')]),
      );
      const warn = jest.spyOn(Logger.prototype, 'warn');

      const result = await service.streamReply(baseRequest(), onEvent);

      expect(result.text).toBe('Fallback reply');
      expect(warn).toHaveBeenCalledWith(
        `${TEXT_MODELS[0]} sent no text within 10 ms, trying the next model`,
      );
    });

    it('should log a finish reason other than STOP', async () => {
      submitDuringRun('submit_recommendations', [
        { tmdbId: 603, type: MediaType.MOVIE, reason: 'Classic' },
      ]);
      model(ModelIndex.TEXT).stream.mockResolvedValue(
        iterate([
          new AIMessageChunk('Cut'),
          new AIMessageChunk({
            content: '',
            additional_kwargs: { finishReason: 'MAX_TOKENS' },
          }),
        ]),
      );
      const warn = jest.spyOn(Logger.prototype, 'warn');

      const result = await service.streamReply(baseRequest(), onEvent);

      expect(result.text).toBe('Cut');
      expect(warn).toHaveBeenCalledWith(
        `Text from ${TEXT_MODELS[0]} ended with MAX_TOKENS after 3 chars`,
      );
    });
  });

  describe('library_query intent', () => {
    beforeEach(() => route(decision({ intent: ChatIntent.LIBRARY_QUERY })));

    it('should give the library agent only library, preference and library submit tools', async () => {
      await service.streamReply(baseRequest(), onEvent);

      expect(agentParams().tools.map((tool) => tool.name)).toEqual([
        'query_library',
        'remember_preference',
        'forget_preference',
        'submit_library_titles',
      ]);
      expect(agentParams().systemPrompt).toContain('Submit at most 7 titles');
    });

    it('should accept only titles from the library and keep the submitted order', async () => {
      libraryToolsService.checkInLibrary.mockResolvedValue([
        { tmdbId: 1399, type: MediaType.TV },
        { tmdbId: 603, type: MediaType.MOVIE },
      ]);
      submitDuringRun('submit_library_titles', [
        { tmdbId: 1399, type: MediaType.TV },
        { tmdbId: 27205, type: MediaType.MOVIE },
        { tmdbId: 603, type: MediaType.MOVIE },
      ]);

      const result = await service.streamReply(baseRequest(), onEvent);

      expect(result.mediaItems).toEqual([
        {
          type: MediaType.TV,
          id: 1399,
          title: 'Гра престолів',
          posterPath: null,
          inLibrary: true,
        },
        {
          type: MediaType.MOVIE,
          id: 603,
          title: 'Матриця',
          posterPath: '/matrix.jpg',
          inLibrary: true,
        },
      ]);
    });

    it('should answer with text only when nothing was submitted', async () => {
      const result = await service.streamReply(baseRequest(), onEvent);

      expect(result).toEqual({
        text: 'Here you go',
        mediaItems: null,
        isError: false,
      });
      expect(textPrompt()).toContain('No cards.');
      expect(textPrompt()).toContain('Agent note: Nothing found');
    });
  });

  describe('prompts and history', () => {
    it('should include sanitized list names, the current date and the summary in prompts', async () => {
      await service.streamReply(
        baseRequest({
          lists: [{ name: 'My "best"\nlist', totalItems: 2 }],
          summary: 'Likes slow sci-fi',
        }),
        onEvent,
      );

      const { systemPrompt } = agentParams();
      expect(systemPrompt).toContain('- "My best list" (2 items)');
      expect(systemPrompt).toContain(new Date().toISOString().split('T')[0]);
      expect(systemPrompt).toContain('Likes slow sci-fi');
      expect(textPrompt()).toContain('Likes slow sci-fi');
    });

    it('should include the taste profile and saved preferences with short ids in prompts', async () => {
      await service.streamReply(
        baseRequest({
          tasteProfile: {
            text: 'Loves slow-burn thrillers',
            generatedAt: new Date('2026-10-01T12:00:00Z'),
          },
          preferences: [
            { id: 'uuid-1', text: "Doesn't like horror" },
            { id: 'uuid-2', text: 'Watches "with"\nkids' },
          ] as UserPreference[],
        }),
        onEvent,
      );

      const { systemPrompt } = agentParams();
      expect(systemPrompt).toContain('lists on 2026-10-01');
      expect(systemPrompt).toContain('Loves slow-burn thrillers');
      expect(systemPrompt).toContain("- [p1] Doesn't like horror");
      expect(systemPrompt).toContain('- [p2] Watches with kids');
      expect(textPrompt()).toContain("- [p1] Doesn't like horror");

      const [userId, refs] = preferenceTools.createTools.mock.calls[0] as [
        string,
        PreferenceRefs,
      ];
      expect(userId).toBe('user-1');
      expect(refs.resolve('p2')).toBe('uuid-2');
    });

    it('should include the taste data from the library in the recommend prompt', async () => {
      libraryToolsService.getTasteData.mockResolvedValue({
        ...EMPTY_TASTE_DATA,
        averageRating: 7.84,
        favoriteTitles: [
          {
            tmdbId: 94605,
            title: 'Arcane',
            type: MediaType.TV,
            year: 2021,
            userRating: 10,
            dateRated: null,
          },
        ],
        genres: [
          { name: 'Fantasy', count: 150, ratedCount: 60, averageRating: 8.2 },
        ],
      });

      await service.streamReply(baseRequest(), onEvent);

      expect(libraryToolsService.getTasteData).toHaveBeenCalledWith(
        'user-1',
        TASTE_DATA_LIMITS,
      );
      const { systemPrompt } = agentParams();
      expect(systemPrompt).toContain("Taste data from the user's lists");
      expect(systemPrompt).toContain(
        'Favorite titles: Arcane (2021, tv, rated 10, tmdb 94605)',
      );
      expect(systemPrompt).toContain("User's average rating: 7.84");
      expect(systemPrompt).toContain('Fantasy (150, avg 8.2)');
    });

    it('should leave out the taste data when the library has none', async () => {
      await service.streamReply(baseRequest(), onEvent);

      expect(agentParams().systemPrompt).not.toContain('Taste data');
    });

    describe('themed requests', () => {
      const theme = { keywords: ['christmas'], genres: [], country: null };
      const themeTitles = (count: number) =>
        Array.from({ length: count }, (_, index) => ({
          tmdbId: index + 1,
          title: `Christmas ${index}`,
          type: MediaType.MOVIE,
          year: 2020,
          genres: ['Comedy'],
          keywords: ['christmas'],
          userRating: null,
        }));
      const request = () =>
        baseRequest({
          tasteProfile: {
            text: 'Loves fantasy',
            generatedAt: new Date(),
          } as ConversationRequestDto['tasteProfile'],
        });

      beforeEach(() => {
        route(decision({ theme }));
        libraryToolsService.getTasteData.mockResolvedValue({
          ...EMPTY_TASTE_DATA,
          averageRating: 7,
        });
      });

      it('should use only the theme data when the user has enough titles', async () => {
        libraryToolsService.getThemeTitles.mockResolvedValue(
          themeTitles(THEME_MIN_TITLES),
        );

        await service.streamReply(request(), onEvent);

        const { systemPrompt } = agentParams();
        expect(libraryToolsService.getThemeTitles).toHaveBeenCalledWith(
          'user-1',
          theme,
        );
        expect(systemPrompt).toContain('Theme: christmas. 5 titles');
        expect(systemPrompt).toContain('the request and its theme');
        expect(systemPrompt).not.toContain('Loves fantasy');
        expect(systemPrompt).not.toMatch(/\{\{\w+\}\}/);
        expect(textPrompt()).not.toContain('Loves fantasy');
        expect(libraryToolsService.getTasteData).not.toHaveBeenCalled();
      });

      it('should list theme candidates and accept them as cards', async () => {
        themeCandidates.findCandidates.mockResolvedValue([
          {
            tmdbId: 603,
            type: MediaType.MOVIE,
            title: 'Elf',
            releaseDate: '2003-10-09',
            rating: 6.7,
            genres: ['Comedy'],
            similarTo: ['The Christmas Chronicles (rated 7)'],
          },
        ]);
        agentRun(async () => {
          await agentTool('submit_recommendations').invoke({
            items: [{ tmdbId: 603, type: MediaType.MOVIE, reason: 'Fits' }],
          });
          return [new AIMessage('Done')];
        });

        const reply = await service.streamReply(request(), onEvent);

        expect(agentParams().systemPrompt).toContain(
          'Elf (movie, tmdb 603, 2003, rating 6.7; Comedy) - similar to The Christmas Chronicles (rated 7)',
        );
        expect(reply.mediaItems).toHaveLength(1);
      });

      it('should add the general taste when the user has few titles', async () => {
        libraryToolsService.getThemeTitles.mockResolvedValue(
          themeTitles(THEME_MIN_TITLES - 1),
        );

        await service.streamReply(request(), onEvent);

        const { systemPrompt } = agentParams();
        expect(systemPrompt).toContain('Theme: christmas. 4 titles');
        expect(systemPrompt).toContain('Loves fantasy');
        expect(textPrompt()).toContain('Loves fantasy');
        expect(libraryToolsService.getTasteData).toHaveBeenCalled();
      });

      it('should use the general search rules without a theme', async () => {
        route(decision());

        await service.streamReply(request(), onEvent);

        expect(libraryToolsService.getThemeTitles).not.toHaveBeenCalled();
        expect(agentParams().systemPrompt).toContain('Pick taste anchors');
      });
    });

    it('should not load the taste data for the library agent', async () => {
      route(decision({ intent: ChatIntent.LIBRARY_QUERY }));

      await service.streamReply(baseRequest(), onEvent);

      expect(libraryToolsService.getTasteData).not.toHaveBeenCalled();
      expect(agentParams().systemPrompt).not.toContain('Taste data');
    });

    it('should use the no-preferences context when nothing was saved', async () => {
      await service.streamReply(baseRequest(), onEvent);

      expect(agentParams().systemPrompt).toContain(
        'The user has no saved preferences from chat yet.',
      );
      expect(agentParams().systemPrompt).not.toContain('Taste profile');
    });

    it('should use the no-lists context when the user has no lists', async () => {
      await service.streamReply(baseRequest({ lists: [] }), onEvent);

      expect(agentParams().systemPrompt).toContain(
        'The user has no lists uploaded yet',
      );
    });

    it('should map history to human and AI messages with recommended and library cards', async () => {
      await service.streamReply(
        baseRequest({
          history: [
            { author: MessageAuthor.USER, text: 'Hi' } as ChatMessage,
            {
              author: MessageAuthor.ASSISTANT,
              text: 'Try these',
              mediaItems: [
                {
                  type: MediaType.MOVIE,
                  id: 603,
                  title: 'The Matrix',
                  posterPath: null,
                },
                {
                  type: MediaType.TV,
                  id: 1399,
                  title: 'GoT',
                  posterPath: null,
                  inLibrary: true,
                },
              ],
            } as ChatMessage,
            { author: MessageAuthor.USER, text: 'More' } as ChatMessage,
          ],
        }),
        onEvent,
      );

      const [{ messages }] = agentStream.mock.calls[0];
      expect(messages[0]).toBeInstanceOf(HumanMessage);
      expect(messages[1]).toBeInstanceOf(AIMessage);
      expect(messages[1].text).toBe(
        'Try these\n\nRecommended:\n- The Matrix (movie, TMDB id 603)\n\nFrom your lists:\n- GoT (tv, TMDB id 1399)',
      );
    });
  });

  describe('summarizeConversation', () => {
    it('should send the previous summary and formatted messages to the precise model', async () => {
      model(ModelIndex.PRECISE).invoke.mockResolvedValue(
        new AIMessage(' Updated summary '),
      );

      const result = await service.summarizeConversation('Old summary', [
        { author: MessageAuthor.USER, text: 'I hate horror' } as ChatMessage,
        { author: MessageAuthor.ASSISTANT, text: 'Noted' } as ChatMessage,
      ]);

      const [[message]] = model(ModelIndex.PRECISE).invoke.mock.calls[0] as [
        BaseMessage[],
      ];
      expect(message.content).toContain('Old summary');
      expect(message.content).toContain('User: I hate horror');
      expect(message.content).toContain('Assistant: Noted');
      expect(result).toBe('Updated summary');
    });

    it('should throw when the model returns an empty summary', async () => {
      model(ModelIndex.PRECISE).invoke.mockResolvedValue(new AIMessage(''));

      await expect(service.summarizeConversation(null, [])).rejects.toThrow(
        'Summary model returned an empty response',
      );
    });
  });

  describe('generateTasteProfile', () => {
    const source = {
      library: { summary: { total: 2 } },
      trends: { byYear: [], recent: null },
    } as never;

    it('should send the source data to the precise model', async () => {
      model(ModelIndex.PRECISE).invoke.mockResolvedValue(
        new AIMessage(' Likes thrillers '),
      );

      const result = await service.generateTasteProfile(source);

      const [[message]] = model(ModelIndex.PRECISE).invoke.mock.calls[0] as [
        BaseMessage[],
      ];
      expect(message.content).toContain(JSON.stringify(source));
      expect(result).toBe('Likes thrillers');
    });

    it('should throw when the model returns an empty profile', async () => {
      model(ModelIndex.PRECISE).invoke.mockResolvedValue(new AIMessage(''));

      await expect(service.generateTasteProfile(source)).rejects.toThrow(
        'Taste profile model returned an empty response',
      );
    });
  });

  describe('error mapping', () => {
    const fail = (error: Error) => {
      agentStream.mockRejectedValue(error);
      return service.streamReply(baseRequest(), onEvent);
    };
    const withStatus = (statusCode: number, message = 'failed') =>
      Object.assign(new Error(message), { name: 'RequestError', statusCode });

    it('should map rate limit errors to 429', async () => {
      await expect(
        fail(withStatus(HttpStatus.TOO_MANY_REQUESTS)),
      ).rejects.toMatchObject({
        status: HttpStatus.TOO_MANY_REQUESTS,
        message: TranslationKeys.ERROR_AI_RATE_LIMIT,
      });
    });

    it('should map rate limit errors wrapped by middleware to 429', async () => {
      const wrapped = new Error('wrapped', {
        cause: new Error('wrapped', {
          cause: withStatus(HttpStatus.TOO_MANY_REQUESTS),
        }),
      });

      await expect(fail(wrapped)).rejects.toMatchObject({
        status: HttpStatus.TOO_MANY_REQUESTS,
        message: TranslationKeys.ERROR_AI_RATE_LIMIT,
      });
    });

    it('should map exhausted daily quota to the daily quota message', async () => {
      const error = new DailyQuotaExhaustedError(
        withStatus(HttpStatus.TOO_MANY_REQUESTS, 'requests per day'),
      );

      await expect(fail(error)).rejects.toMatchObject({
        status: HttpStatus.TOO_MANY_REQUESTS,
        message: TranslationKeys.ERROR_AI_DAILY_QUOTA,
      });
    });

    it('should map blocked prompts to BadRequestException', async () => {
      const error = Object.assign(new Error('blocked'), {
        name: 'PromptBlockedError',
      });

      await expect(fail(error)).rejects.toThrow(
        new BadRequestException(TranslationKeys.ERROR_AI_SAFETY_BLOCK),
      );
    });

    it('should map 400 safety errors to BadRequestException', async () => {
      await expect(
        fail(withStatus(HttpStatus.BAD_REQUEST, 'Blocked by SAFETY')),
      ).rejects.toThrow(
        new BadRequestException(TranslationKeys.ERROR_AI_SAFETY_BLOCK),
      );
    });

    it('should map other 400 errors to InternalServerErrorException', async () => {
      await expect(fail(withStatus(HttpStatus.BAD_REQUEST))).rejects.toThrow(
        new InternalServerErrorException(
          TranslationKeys.ERROR_AI_SERVICE_UNAVAILABLE,
        ),
      );
    });

    it('should map auth errors to InternalServerErrorException', async () => {
      await expect(fail(withStatus(HttpStatus.FORBIDDEN))).rejects.toThrow(
        new InternalServerErrorException(
          TranslationKeys.ERROR_AI_SERVICE_UNAVAILABLE,
        ),
      );
    });

    it('should map server errors to ServiceUnavailableException', async () => {
      await expect(
        fail(withStatus(HttpStatus.SERVICE_UNAVAILABLE)),
      ).rejects.toThrow(
        new ServiceUnavailableException(
          TranslationKeys.ERROR_AI_SERVICE_UNAVAILABLE,
        ),
      );
    });

    it('should map deadline timeouts to ServiceUnavailableException', async () => {
      const error = Object.assign(new Error('timed out'), {
        name: 'TimeoutError',
      });

      await expect(fail(error)).rejects.toThrow(
        new ServiceUnavailableException(
          TranslationKeys.ERROR_AI_SERVICE_UNAVAILABLE,
        ),
      );
    });

    it('should map model call limit errors to the step limit message', async () => {
      const error = Object.assign(new Error('limit'), {
        name: 'ModelCallLimitMiddlewareError',
      });

      await expect(fail(error)).rejects.toThrow(
        new InternalServerErrorException(TranslationKeys.ERROR_AI_STEP_LIMIT),
      );
    });

    it('should map unknown errors to InternalServerErrorException', async () => {
      await expect(fail(new Error('boom'))).rejects.toThrow(
        new InternalServerErrorException(
          TranslationKeys.ERROR_AI_UNEXPECTED_ERROR,
        ),
      );
    });

    it('should map text step failures without cards', async () => {
      route(decision({ intent: ChatIntent.CHAT }));
      const error = withStatus(HttpStatus.FORBIDDEN);
      model(ModelIndex.TEXT).stream.mockRejectedValue(error);
      model(ModelIndex.TEXT_FALLBACK).stream.mockRejectedValue(error);
      model(ModelIndex.TEXT_LAST).stream.mockRejectedValue(error);

      await expect(service.streamReply(baseRequest(), onEvent)).rejects.toThrow(
        new InternalServerErrorException(
          TranslationKeys.ERROR_AI_SERVICE_UNAVAILABLE,
        ),
      );
    });
  });
});
