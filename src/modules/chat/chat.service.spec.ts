import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { FindManyOptions, Repository } from 'typeorm';

import { TranslationKeys } from 'src/const/translations/keys';
import { ChatMessage, MediaType, MessageAuthor } from 'src/entities';
import { TranslationService } from 'src/modules/translation/translation.service';

import { AiService } from '../ai/ai.service';
import { ListService } from '../list/list.service';
import { TmdbService } from '../tmdb/tmdb.service';

import { ChatService } from './chat.service';

jest.mock('@langchain/google', () => ({ ChatGoogle: jest.fn() }));

describe('ChatService', () => {
  let service: ChatService;
  let chatMessageRepository: jest.Mocked<Repository<ChatMessage>>;
  let aiService: jest.Mocked<AiService>;
  let listService: jest.Mocked<ListService>;
  let tmdbService: jest.Mocked<TmdbService>;

  const mockUserId = 'user-uuid';
  const mockUser = { id: mockUserId, language: 'uk-UA' };

  const mockLists = [{ name: 'My Movies', totalItems: 3 }];

  const mockHistoryMessage = {
    id: 'msg-1',
    text: 'Previous message',
    author: MessageAuthor.USER,
  } as ChatMessage;

  const mockRecommendedMessage = {
    id: 'msg-0',
    mediaItems: [
      { type: MediaType.TV, id: 1399, title: 'GoT', posterPath: null },
      { type: MediaType.MOVIE, id: 603, title: 'Matrix', posterPath: null },
    ],
  } as ChatMessage;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ChatService,
        {
          provide: TranslationService,
          useValue: { t: jest.fn((key: string) => key) },
        },
        {
          provide: AiService,
          useValue: { getRecommendations: jest.fn() },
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
        {
          provide: TmdbService,
          useValue: { movieDetails: jest.fn(), getTVShowDetails: jest.fn() },
        },
      ],
    }).compile();

    service = module.get<ChatService>(ChatService);
    chatMessageRepository = module.get(getRepositoryToken(ChatMessage));
    aiService = module.get(AiService);
    listService = module.get(ListService);
    tmdbService = module.get(TmdbService);
  });

  afterEach(() => jest.clearAllMocks());

  describe('processUserMessage', () => {
    beforeEach(() => {
      listService.findCompletedListSummaries.mockResolvedValue(mockLists);
      chatMessageRepository.create.mockImplementation(
        (data: any) => data as ChatMessage,
      );
      chatMessageRepository.save.mockImplementation((msg) =>
        Promise.resolve(msg as ChatMessage),
      );
      chatMessageRepository.count.mockResolvedValue(1);
      chatMessageRepository.find.mockImplementation(
        (options?: FindManyOptions<ChatMessage>) =>
          Promise.resolve(
            options?.select ? [mockRecommendedMessage] : [mockHistoryMessage],
          ),
      );
      tmdbService.movieDetails.mockResolvedValue({
        id: 27205,
        title: 'Початок',
        posterPath: '/inception.jpg',
      } as never);
      tmdbService.getTVShowDetails.mockResolvedValue({
        id: 91239,
        name: 'Бріджертони',
        posterPath: '/bridgerton.jpg',
      } as never);
    });

    it('should call AI with lists, history and previously recommended keys, then save resolved cards', async () => {
      aiService.getRecommendations.mockResolvedValue({
        text: 'Here are my recommendations',
        recommendations: [
          { tmdbId: 27205, type: MediaType.MOVIE, reason: 'Mind-bending' },
          { tmdbId: 91239, type: MediaType.TV, reason: 'Romance' },
        ],
      });

      await service.processUserMessage(mockUser as never, {
        message: 'Recommend me something',
      });

      expect(chatMessageRepository.create).toHaveBeenCalledWith({
        userId: mockUserId,
        text: 'Recommend me something',
        author: MessageAuthor.USER,
        mediaItems: null,
      });
      expect(chatMessageRepository.find).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            userId: mockUserId,
            author: MessageAuthor.ASSISTANT,
          }),
        }),
      );
      expect(aiService.getRecommendations).toHaveBeenCalledWith({
        userId: mockUserId,
        lists: mockLists,
        history: [mockHistoryMessage],
        previouslyRecommended: new Set(['tv:1399', 'movie:603']),
      });
      expect(tmdbService.movieDetails).toHaveBeenCalledWith(27205, 'uk-UA');
      expect(tmdbService.getTVShowDetails).toHaveBeenCalledWith(91239, 'uk-UA');
      expect(chatMessageRepository.save).toHaveBeenLastCalledWith(
        expect.objectContaining({
          userId: mockUserId,
          text: 'Here are my recommendations',
          author: MessageAuthor.ASSISTANT,
          mediaItems: [
            {
              type: MediaType.MOVIE,
              id: 27205,
              title: 'Початок',
              posterPath: '/inception.jpg',
              reason: 'Mind-bending',
            },
            {
              type: MediaType.TV,
              id: 91239,
              title: 'Бріджертони',
              posterPath: '/bridgerton.jpg',
              reason: 'Romance',
            },
          ],
          isError: false,
        }),
      );
    });

    it('should save assistant message without mediaItems when AI returns no recommendations', async () => {
      aiService.getRecommendations.mockResolvedValue({
        text: 'I have no recommendations',
        recommendations: [],
      });

      await service.processUserMessage(mockUser as never, { message: 'Hi' });

      expect(tmdbService.movieDetails).not.toHaveBeenCalled();
      expect(chatMessageRepository.save).toHaveBeenLastCalledWith(
        expect.objectContaining({
          text: 'I have no recommendations',
          author: MessageAuthor.ASSISTANT,
          mediaItems: null,
          isError: false,
        }),
      );
    });

    it('should include only successfully resolved media items', async () => {
      aiService.getRecommendations.mockResolvedValue({
        text: 'Recommendations',
        recommendations: [
          { tmdbId: 27205, type: MediaType.MOVIE, reason: 'a' },
          { tmdbId: 1, type: MediaType.MOVIE, reason: 'b' },
        ],
      });
      tmdbService.movieDetails
        .mockResolvedValueOnce({
          id: 27205,
          title: 'Inception',
          posterPath: null,
        } as never)
        .mockRejectedValueOnce(new Error('Not found'));

      await service.processUserMessage(mockUser as never, { message: 'Test' });

      expect(chatMessageRepository.save).toHaveBeenLastCalledWith(
        expect.objectContaining({
          text: 'Recommendations',
          mediaItems: [
            {
              type: MediaType.MOVIE,
              id: 27205,
              title: 'Inception',
              posterPath: null,
              reason: 'a',
            },
          ],
          isError: false,
        }),
      );
    });

    it('should save error message when no media item can be resolved', async () => {
      aiService.getRecommendations.mockResolvedValue({
        text: 'Recommendations',
        recommendations: [{ tmdbId: 1, type: MediaType.MOVIE, reason: 'a' }],
      });
      tmdbService.movieDetails.mockRejectedValue(new Error('Not found'));

      await service.processUserMessage(mockUser as never, { message: 'Test' });

      expect(chatMessageRepository.save).toHaveBeenLastCalledWith(
        expect.objectContaining({
          text: TranslationKeys.ERROR_RECOMMENDATIONS_FAILED,
          mediaItems: null,
          isError: true,
        }),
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
    it('should delete all messages for user', async () => {
      chatMessageRepository.delete.mockResolvedValue({ affected: 5, raw: {} });

      await service.clearChatHistory(mockUserId);

      expect(chatMessageRepository.delete).toHaveBeenCalledWith({
        userId: mockUserId,
      });
    });
  });
});
