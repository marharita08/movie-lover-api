import { ServiceUnavailableException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { lastValueFrom, toArray } from 'rxjs';
import { Repository } from 'typeorm';

import { TranslationKeys } from 'src/const/translations/keys';
import {
  ChatMessage,
  Language,
  MediaItemRecommendation,
  MediaType,
  MessageAuthor,
} from 'src/entities';
import { TranslationService } from 'src/modules/translation/translation.service';

import { AiService } from '../ai/ai.service';
import { AiStreamEventType } from '../ai/dto/ai-stream-event.dto';
import { ListService } from '../list/list.service';
import { TasteProfileService } from '../profile/taste-profile.service';
import { UserPreferenceService } from '../user-preference/user-preference.service';

import { ChatService } from './chat.service';
import { ChatSummaryService } from './chat-summary.service';
import { ChatStreamEventType } from './dto';

jest.mock('@langchain/google', () => ({ ChatGoogle: jest.fn() }));

describe('ChatService', () => {
  let service: ChatService;
  let chatMessageRepository: jest.Mocked<Repository<ChatMessage>>;
  let aiService: { streamReply: jest.Mock };
  let listService: jest.Mocked<ListService>;
  let chatSummaryService: {
    getConversationContext: jest.Mock;
    scheduleUpdate: jest.Mock;
    deleteSummary: jest.Mock;
  };

  const mockUserId = 'user-uuid';
  const mockUser = { id: mockUserId, language: Language.UKRAINIAN };

  const mockLists = [{ name: 'My Movies', totalItems: 3 }];

  const mockTasteProfile = {
    userId: mockUserId,
    text: 'Likes thrillers',
    generatedAt: new Date('2026-10-01T00:00:00Z'),
  };

  const mockPreferences = [{ id: 'pref-1', text: "Doesn't like horror" }];

  const mockHistory = [
    { id: 'msg-1', text: 'Previous', author: MessageAuthor.USER },
    { id: 'msg-2', text: 'Recommend', author: MessageAuthor.USER },
  ] as ChatMessage[];

  const mockRecommendedMessage = {
    id: 'msg-0',
    mediaItems: [
      { type: MediaType.TV, id: 1399, title: 'GoT', posterPath: null },
      { type: MediaType.MOVIE, id: 603, title: 'Matrix', posterPath: null },
      {
        type: MediaType.MOVIE,
        id: 27205,
        title: 'Inception',
        posterPath: null,
        inLibrary: true,
      },
    ],
  } as ChatMessage;

  const mediaItem: MediaItemRecommendation = {
    type: MediaType.MOVIE,
    id: 27205,
    title: 'Початок',
    posterPath: '/inception.jpg',
    reason: 'Mind-bending',
    inLibrary: false,
  };

  const send = (message = 'Recommend me something') =>
    lastValueFrom(
      service
        .processUserMessage(mockUser as never, { message })
        .pipe(toArray()),
    );

  beforeEach(async () => {
    aiService = { streamReply: jest.fn() };
    chatSummaryService = {
      getConversationContext: jest.fn(),
      scheduleUpdate: jest.fn(),
      deleteSummary: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ChatService,
        {
          provide: TranslationService,
          useValue: { t: jest.fn((key: string) => key) },
        },
        { provide: AiService, useValue: aiService },
        { provide: ChatSummaryService, useValue: chatSummaryService },
        {
          provide: TasteProfileService,
          useValue: { findOne: jest.fn().mockResolvedValue(mockTasteProfile) },
        },
        {
          provide: UserPreferenceService,
          useValue: { findAll: jest.fn().mockResolvedValue(mockPreferences) },
        },
        {
          provide: ListService,
          useValue: { findCompletedListSummaries: jest.fn() },
        },
        {
          provide: getRepositoryToken(ChatMessage),
          useValue: {
            create: jest.fn(),
            save: jest.fn(),
            find: jest.fn(),
            count: jest.fn(),
            delete: jest.fn(),
          },
        },
      ],
    }).compile();

    service = module.get<ChatService>(ChatService);
    chatMessageRepository = module.get(getRepositoryToken(ChatMessage));
    listService = module.get(ListService);
  });

  afterEach(() => jest.clearAllMocks());

  describe('processUserMessage', () => {
    beforeEach(() => {
      listService.findCompletedListSummaries.mockResolvedValue(mockLists);
      chatMessageRepository.create.mockImplementation(
        (data: any) => data as ChatMessage,
      );
      chatMessageRepository.save.mockImplementation((msg) =>
        Promise.resolve({ ...msg, id: `saved-${msg.author}` } as ChatMessage),
      );
      chatMessageRepository.find.mockResolvedValue([mockRecommendedMessage]);
      chatSummaryService.getConversationContext.mockResolvedValue({
        summary: 'Likes sci-fi',
        history: mockHistory,
      });
      aiService.streamReply.mockImplementation(async (_request, onEvent) => {
        onEvent({ type: AiStreamEventType.THINKING, text: 'Hmm' });
        onEvent({ type: AiStreamEventType.MEDIA, items: [mediaItem] });
        onEvent({ type: AiStreamEventType.DELTA, text: 'Here ' });
        onEvent({ type: AiStreamEventType.DELTA, text: 'you go' });
        return { text: 'Here you go', mediaItems: [mediaItem], isError: false };
      });
    });

    it('should stream the saved user message, AI events and the saved assistant message', async () => {
      const events = await send();

      expect(events).toEqual([
        {
          type: ChatStreamEventType.USER_MESSAGE,
          data: {
            id: 'saved-user',
            userId: mockUserId,
            text: 'Recommend me something',
            author: MessageAuthor.USER,
            mediaItems: null,
          },
        },
        { type: ChatStreamEventType.THINKING, data: { text: 'Hmm' } },
        { type: ChatStreamEventType.MEDIA, data: { items: [mediaItem] } },
        { type: ChatStreamEventType.DELTA, data: { text: 'Here ' } },
        { type: ChatStreamEventType.DELTA, data: { text: 'you go' } },
        {
          type: ChatStreamEventType.DONE,
          data: {
            id: 'saved-assistant',
            userId: mockUserId,
            text: 'Here you go',
            author: MessageAuthor.ASSISTANT,
            mediaItems: [mediaItem],
            isError: false,
          },
        },
      ]);
    });

    it('should pass lists, summary, profile, preferences, history and previously recommended keys to the AI', async () => {
      await send();

      expect(chatMessageRepository.find).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            userId: mockUserId,
            author: MessageAuthor.ASSISTANT,
          }),
        }),
      );
      expect(aiService.streamReply).toHaveBeenCalledWith(
        {
          userId: mockUserId,
          language: Language.UKRAINIAN,
          lists: mockLists,
          summary: 'Likes sci-fi',
          tasteProfile: mockTasteProfile,
          preferences: mockPreferences,
          history: mockHistory,
          previouslyRecommended: new Set(['tv:1399', 'movie:603']),
        },
        expect.any(Function),
      );
    });

    it('should schedule a summary update with the unsummarized message count', async () => {
      await send();

      expect(chatSummaryService.scheduleUpdate).toHaveBeenCalledWith(
        mockUserId,
        mockHistory.length + 1,
      );
    });

    it('should save an error reply from the AI and finish with done', async () => {
      aiService.streamReply.mockResolvedValue({
        text: TranslationKeys.ERROR_RECOMMENDATIONS_FAILED,
        mediaItems: null,
        isError: true,
      });

      const events = await send();

      expect(events.at(-1)).toEqual({
        type: ChatStreamEventType.DONE,
        data: expect.objectContaining({
          text: TranslationKeys.ERROR_RECOMMENDATIONS_FAILED,
          mediaItems: null,
          isError: true,
        }),
      });
    });

    it('should save and emit an error message when the AI fails', async () => {
      aiService.streamReply.mockRejectedValue(
        new ServiceUnavailableException(
          TranslationKeys.ERROR_AI_SERVICE_UNAVAILABLE,
        ),
      );

      const events = await send();

      expect(chatMessageRepository.save).toHaveBeenLastCalledWith(
        expect.objectContaining({
          text: TranslationKeys.ERROR_AI_SERVICE_UNAVAILABLE,
          author: MessageAuthor.ASSISTANT,
          isError: true,
        }),
      );
      expect(events.at(-1)).toEqual({
        type: ChatStreamEventType.ERROR,
        data: {
          message: TranslationKeys.ERROR_AI_SERVICE_UNAVAILABLE,
          chatMessage: expect.objectContaining({ isError: true }),
        },
      });
      expect(chatSummaryService.scheduleUpdate).not.toHaveBeenCalled();
    });

    it('should emit a generic error without saving when the user message cannot be saved', async () => {
      chatMessageRepository.save.mockRejectedValue(new Error('db down'));

      const events = await send();

      expect(events).toEqual([
        {
          type: ChatStreamEventType.ERROR,
          data: {
            message: TranslationKeys.ERROR_AI_UNEXPECTED_ERROR,
            chatMessage: null,
          },
        },
      ]);
      expect(aiService.streamReply).not.toHaveBeenCalled();
    });

    it('should keep processing and save the reply after the client unsubscribes', async () => {
      let finish: () => void = () => undefined;
      aiService.streamReply.mockImplementation(
        () =>
          new Promise((resolve) => {
            finish = () =>
              resolve({ text: 'Late reply', mediaItems: null, isError: false });
          }),
      );

      const subscription = service
        .processUserMessage(mockUser as never, { message: 'Hi' })
        .subscribe();
      await new Promise((resolve) => setImmediate(resolve));
      subscription.unsubscribe();
      finish();
      await new Promise((resolve) => setImmediate(resolve));

      expect(chatMessageRepository.save).toHaveBeenLastCalledWith(
        expect.objectContaining({ text: 'Late reply' }),
      );
    });
  });

  describe('getChatHistory', () => {
    it('should return paginated chat history', async () => {
      const mockMessages = [
        {
          id: 'msg-1',
          text: 'Message 1',
          author: MessageAuthor.USER,
        } as ChatMessage,
        {
          id: 'msg-2',
          text: 'Message 2',
          author: MessageAuthor.ASSISTANT,
        } as ChatMessage,
      ];

      chatMessageRepository.count.mockResolvedValue(2);
      chatMessageRepository.find.mockResolvedValue(mockMessages);

      const result = await service.getChatHistory(mockUserId, {
        page: 1,
        limit: 20,
      });

      expect(chatMessageRepository.find).toHaveBeenCalledWith({
        where: { userId: mockUserId },
        order: { createdAt: 'DESC' },
        skip: 0,
        take: 20,
      });
      expect(result).toEqual({
        page: 1,
        results: mockMessages,
        totalPages: 1,
        totalResults: 2,
      });
    });

    it('should calculate skip and totalPages correctly for page > 1', async () => {
      chatMessageRepository.count.mockResolvedValue(50);
      chatMessageRepository.find.mockResolvedValue([]);

      const result = await service.getChatHistory(mockUserId, {
        page: 3,
        limit: 20,
      });

      expect(chatMessageRepository.find).toHaveBeenCalledWith(
        expect.objectContaining({ skip: 40, take: 20 }),
      );
      expect(result.totalPages).toBe(3);
    });

    it('should use default pagination values when not provided', async () => {
      chatMessageRepository.count.mockResolvedValue(5);
      chatMessageRepository.find.mockResolvedValue([]);

      await service.getChatHistory(mockUserId, {});

      expect(chatMessageRepository.find).toHaveBeenCalledWith(
        expect.objectContaining({ skip: 0, take: 20 }),
      );
    });

    it('should create and return welcome message when no history exists', async () => {
      const welcomeMsg = {
        userId: mockUserId,
        text: TranslationKeys.CHAT_WELCOME_MESSAGE,
        author: MessageAuthor.ASSISTANT,
        mediaItems: null,
      } as ChatMessage;

      chatMessageRepository.count.mockResolvedValue(0);
      chatMessageRepository.create.mockReturnValue(welcomeMsg);
      chatMessageRepository.save.mockResolvedValue(welcomeMsg);

      const result = await service.getChatHistory(mockUserId, {
        page: 1,
        limit: 20,
      });

      expect(chatMessageRepository.create).toHaveBeenCalledWith({
        userId: mockUserId,
        text: TranslationKeys.CHAT_WELCOME_MESSAGE,
        author: MessageAuthor.ASSISTANT,
        mediaItems: null,
      });
      expect(result).toEqual({
        page: 1,
        results: [welcomeMsg],
        totalPages: 1,
        totalResults: 1,
      });
    });
  });

  describe('clearChatHistory', () => {
    it('should delete all messages and the summary for the user', async () => {
      chatMessageRepository.delete.mockResolvedValue({ affected: 5, raw: {} });

      await service.clearChatHistory(mockUserId);

      expect(chatMessageRepository.delete).toHaveBeenCalledWith({
        userId: mockUserId,
      });
      expect(chatSummaryService.deleteSummary).toHaveBeenCalledWith(mockUserId);
    });
  });
});
