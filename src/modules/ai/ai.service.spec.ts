import { AIMessage, HumanMessage } from '@langchain/core/messages';
import type { StructuredToolInterface } from '@langchain/core/tools';
import { ChatGoogle } from '@langchain/google';
import {
  BadRequestException,
  HttpStatus,
  InternalServerErrorException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import {
  createAgent,
  modelCallLimitMiddleware,
  modelFallbackMiddleware,
  modelRetryMiddleware,
} from 'langchain';

import { geminiConfig } from 'src/config';
import { TranslationKeys } from 'src/const/translations/keys';
import { ChatMessage, MediaType, MessageAuthor } from 'src/entities';

import { LibraryToolsService } from '../list/library-tools.service';
import { TranslationService } from '../translation/translation.service';

import { AiService } from './ai.service';
import { GeminiModel } from './const/const';
import { RecommendationRequestDto } from './dto/recommendation-request.dto';
import { LibraryAgentToolsService } from './tools/library-agent-tools.service';
import { SeenMediaTracker } from './tools/seen-media-tracker';
import { TmdbAgentToolsService } from './tools/tmdb-agent-tools.service';

jest.mock('@langchain/google', () => ({
  ChatGoogle: jest.fn().mockImplementation((params) => ({ params })),
}));

jest.mock('langchain', () => ({
  ...jest.requireActual<object>('langchain'),
  createAgent: jest.fn(),
  modelCallLimitMiddleware: jest.fn(() => 'limit'),
  modelFallbackMiddleware: jest.fn(() => 'fallback'),
  modelRetryMiddleware: jest.fn(() => 'retry'),
}));

type AgentParams = {
  tools: StructuredToolInterface[];
  systemPrompt: string;
  middleware: unknown[];
};

describe('AiService', () => {
  let service: AiService;
  let invoke: jest.Mock;
  let tracker: SeenMediaTracker;
  let libraryToolsService: { checkInLibrary: jest.Mock };

  const agentParams = () =>
    (createAgent as jest.Mock).mock.calls[0][0] as AgentParams;

  const submitTool = () =>
    agentParams().tools.find((tool) => tool.name === 'submit_recommendations')!;

  const baseRequest = (
    overrides: Partial<RecommendationRequestDto> = {},
  ): RecommendationRequestDto => ({
    userId: 'user-1',
    lists: [{ name: 'Watchlist', totalItems: 5 }],
    history: [
      {
        author: MessageAuthor.USER,
        text: 'Recommend something',
      } as ChatMessage,
    ],
    previouslyRecommended: new Set(),
    ...overrides,
  });

  const submitDuringRun = (finalText: string) =>
    invoke.mockImplementation(async () => {
      tracker.add(MediaType.MOVIE, 603);
      await submitTool().invoke({
        items: [{ tmdbId: 603, type: MediaType.MOVIE, reason: 'Classic' }],
      });
      return { messages: [new AIMessage(finalText)] };
    });

  beforeEach(async () => {
    invoke = jest.fn();
    (createAgent as jest.Mock).mockReturnValue({ invoke });
    libraryToolsService = { checkInLibrary: jest.fn().mockResolvedValue([]) };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AiService,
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
              return [];
            }),
          },
        },
        {
          provide: LibraryAgentToolsService,
          useValue: { createTools: jest.fn(() => []) },
        },
        { provide: LibraryToolsService, useValue: libraryToolsService },
      ],
    }).compile();

    service = module.get(AiService);
  });

  afterEach(() => jest.clearAllMocks());

  it('should create primary and fallback Gemini models with the configured key', () => {
    expect(ChatGoogle).toHaveBeenCalledWith(
      expect.objectContaining({
        model: GeminiModel.FLASH,
        apiKey: 'test-key',
        maxRetries: 0,
      }),
    );
    expect(ChatGoogle).toHaveBeenCalledWith(
      expect.objectContaining({ model: GeminiModel.FLASH_LITE }),
    );
  });

  it('should build the agent with limit, fallback and retry middleware in that order', async () => {
    invoke.mockResolvedValue({ messages: [new AIMessage('Hello')] });

    await service.getRecommendations(baseRequest());

    expect(agentParams().middleware).toEqual(['limit', 'fallback', 'retry']);
    expect(modelCallLimitMiddleware).toHaveBeenCalledWith(
      expect.objectContaining({ exitBehavior: 'error' }),
    );
    expect(modelFallbackMiddleware).toHaveBeenCalledWith(
      expect.objectContaining({
        params: expect.objectContaining({ model: GeminiModel.FLASH_LITE }),
      }),
    );
    expect(modelRetryMiddleware).toHaveBeenCalledWith(
      expect.objectContaining({ onFailure: 'error' }),
    );
  });

  describe('retryOn', () => {
    it('should treat 429/500/503 as retryable and 400 as not', async () => {
      invoke.mockResolvedValue({ messages: [new AIMessage('Hello')] });
      await service.getRecommendations(baseRequest());

      const { retryOn } = (modelRetryMiddleware as jest.Mock).mock.calls[0][0];
      const withStatus = (statusCode: number) =>
        Object.assign(new Error('x'), { statusCode });

      expect(retryOn(withStatus(HttpStatus.TOO_MANY_REQUESTS))).toBe(true);
      expect(retryOn(withStatus(HttpStatus.SERVICE_UNAVAILABLE))).toBe(true);
      expect(retryOn(withStatus(HttpStatus.INTERNAL_SERVER_ERROR))).toBe(true);
      expect(retryOn(withStatus(HttpStatus.BAD_REQUEST))).toBe(false);
      expect(retryOn(new Error('no status'))).toBe(false);
    });
  });

  it('should include sanitized list names and the current date in the system prompt', async () => {
    invoke.mockResolvedValue({ messages: [new AIMessage('Hello')] });

    await service.getRecommendations(
      baseRequest({ lists: [{ name: 'My "best"\nlist', totalItems: 2 }] }),
    );

    const { systemPrompt } = agentParams();
    expect(systemPrompt).toContain('- "My best list" (2 items)');
    expect(systemPrompt).toContain(new Date().toISOString().split('T')[0]);
  });

  it('should use the no-lists context when the user has no lists', async () => {
    invoke.mockResolvedValue({ messages: [new AIMessage('Hello')] });

    await service.getRecommendations(baseRequest({ lists: [] }));

    expect(agentParams().systemPrompt).toContain(
      'The user has no lists uploaded yet',
    );
  });

  it('should map history to human and AI messages and append recommended titles', async () => {
    invoke.mockResolvedValue({ messages: [new AIMessage('Hello')] });

    await service.getRecommendations(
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
            ],
          } as ChatMessage,
        ],
      }),
    );

    const [{ messages }] = invoke.mock.calls[0];
    expect(messages[0]).toBeInstanceOf(HumanMessage);
    expect(messages[0].text).toBe('Hi');
    expect(messages[1]).toBeInstanceOf(AIMessage);
    expect(messages[1].text).toBe(
      'Try these\n\nRecommended:\n- The Matrix (movie, TMDB id 603)',
    );
  });

  it('should return the final text without recommendations when nothing was submitted', async () => {
    invoke.mockResolvedValue({
      messages: [new HumanMessage('Hi'), new AIMessage('  Just text  ')],
    });

    const result = await service.getRecommendations(baseRequest());

    expect(result).toEqual({ text: 'Just text', recommendations: [] });
  });

  it('should return the final text and the accepted recommendations', async () => {
    submitDuringRun('A classic pick');

    const result = await service.getRecommendations(baseRequest());

    expect(result).toEqual({
      text: 'A classic pick',
      recommendations: [
        { tmdbId: 603, type: MediaType.MOVIE, reason: 'Classic' },
      ],
    });
    expect(libraryToolsService.checkInLibrary).toHaveBeenCalledWith('user-1', {
      tmdbIds: [603],
    });
  });

  it('should reject submitted titles that are already in the library', async () => {
    libraryToolsService.checkInLibrary.mockResolvedValue([
      { tmdbId: 603, type: MediaType.MOVIE },
    ]);
    submitDuringRun('Nothing new');

    const result = await service.getRecommendations(baseRequest());

    expect(result.recommendations).toEqual([]);
  });

  it('should use the default text when the agent ends with an empty reply after submitting', async () => {
    submitDuringRun('');

    const result = await service.getRecommendations(baseRequest());

    expect(result.text).toBe(TranslationKeys.CHAT_RECOMMENDATIONS_DEFAULT_TEXT);
    expect(result.recommendations).toHaveLength(1);
  });

  it('should throw when the agent ends with an empty reply and no recommendations', async () => {
    invoke.mockResolvedValue({ messages: [new AIMessage('')] });

    await expect(service.getRecommendations(baseRequest())).rejects.toThrow(
      new InternalServerErrorException(
        TranslationKeys.ERROR_AI_UNEXPECTED_ERROR,
      ),
    );
  });

  it('should return accepted recommendations with the default text when the agent fails afterwards', async () => {
    invoke.mockImplementation(async () => {
      tracker.add(MediaType.MOVIE, 603);
      await submitTool().invoke({
        items: [{ tmdbId: 603, type: MediaType.MOVIE, reason: 'Classic' }],
      });
      throw new Error('Model call limits exceeded');
    });

    const result = await service.getRecommendations(baseRequest());

    expect(result).toEqual({
      text: TranslationKeys.CHAT_RECOMMENDATIONS_DEFAULT_TEXT,
      recommendations: [
        { tmdbId: 603, type: MediaType.MOVIE, reason: 'Classic' },
      ],
    });
  });

  describe('error mapping', () => {
    const fail = (error: Error) => {
      invoke.mockRejectedValue(error);
      return service.getRecommendations(baseRequest());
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

    it('should map unknown errors to InternalServerErrorException', async () => {
      await expect(fail(new Error('boom'))).rejects.toThrow(
        new InternalServerErrorException(
          TranslationKeys.ERROR_AI_UNEXPECTED_ERROR,
        ),
      );
    });
  });
});
