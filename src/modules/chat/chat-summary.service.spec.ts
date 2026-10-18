import { getQueueToken } from '@nestjs/bullmq';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { FindOperator } from 'typeorm';

import { ChatMessage, ChatSummary, MessageAuthor } from 'src/entities';

import { AiService } from '../ai/ai.service';
import { HISTORY_WINDOW, SUMMARY_BATCH_SIZE } from '../ai/const/const';

import { ChatSummaryService } from './chat-summary.service';
import {
  CHAT_SUMMARY_JOB,
  CHAT_SUMMARY_QUEUE,
} from './const/chat-summary-queue';

jest.mock('@langchain/google', () => ({ ChatGoogle: jest.fn() }));

describe('ChatSummaryService', () => {
  let service: ChatSummaryService;
  let summaryRepository: {
    findOne: jest.Mock;
    upsert: jest.Mock;
    delete: jest.Mock;
  };
  let messageRepository: { find: jest.Mock; exists: jest.Mock };
  let queue: { add: jest.Mock };
  let aiService: { summarizeConversation: jest.Mock };

  const userId = 'user-1';
  const summarizedUntil = new Date('2026-10-01T10:00:00.123Z');

  const messages = (count: number) =>
    Array.from(
      { length: count },
      (_, i) =>
        ({
          id: `msg-${i}`,
          text: `Message ${i}`,
          author: i % 2 === 0 ? MessageAuthor.USER : MessageAuthor.ASSISTANT,
          createdAt: new Date(Date.UTC(2026, 9, 2, 0, i)),
        }) as ChatMessage,
    );

  beforeEach(async () => {
    summaryRepository = {
      findOne: jest.fn().mockResolvedValue(null),
      upsert: jest.fn(),
      delete: jest.fn(),
    };
    messageRepository = {
      find: jest.fn().mockResolvedValue([]),
      exists: jest.fn().mockResolvedValue(true),
    };
    queue = { add: jest.fn() };
    aiService = {
      summarizeConversation: jest.fn().mockResolvedValue('New summary'),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ChatSummaryService,
        {
          provide: getRepositoryToken(ChatSummary),
          useValue: summaryRepository,
        },
        {
          provide: getRepositoryToken(ChatMessage),
          useValue: messageRepository,
        },
        { provide: getQueueToken(CHAT_SUMMARY_QUEUE), useValue: queue },
        { provide: AiService, useValue: aiService },
      ],
    }).compile();

    service = module.get(ChatSummaryService);
  });

  afterEach(() => jest.clearAllMocks());

  describe('getConversationContext', () => {
    it('should return all non-error messages in chronological order when there is no summary', async () => {
      const history = messages(3);
      messageRepository.find.mockResolvedValue([...history].reverse());

      const result = await service.getConversationContext(userId);

      expect(result).toEqual({ summary: null, history });
      expect(messageRepository.find).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { userId, isError: false },
          order: { createdAt: 'DESC' },
        }),
      );
    });

    it('should return the summary and only messages after it', async () => {
      summaryRepository.findOne.mockResolvedValue({
        userId,
        text: 'Old summary',
        summarizedUntil,
      });

      const result = await service.getConversationContext(userId);

      expect(result.summary).toBe('Old summary');
      const { where } = messageRepository.find.mock.calls[0][0];
      const createdAt = where.createdAt as FindOperator<unknown>;
      expect(createdAt.getSql!('"createdAt"')).toBe(
        `date_trunc('milliseconds', "createdAt") > :summarizedUntil`,
      );
      expect(createdAt.objectLiteralParameters).toEqual({ summarizedUntil });
    });
  });

  describe('scheduleUpdate', () => {
    it('should not queue a job until a full batch is outside the history window', async () => {
      await service.scheduleUpdate(
        userId,
        HISTORY_WINDOW + SUMMARY_BATCH_SIZE - 1,
      );

      expect(queue.add).not.toHaveBeenCalled();
    });

    it('should queue a deduplicated job once a full batch is outside the window', async () => {
      await service.scheduleUpdate(userId, HISTORY_WINDOW + SUMMARY_BATCH_SIZE);

      expect(queue.add).toHaveBeenCalledWith(
        CHAT_SUMMARY_JOB,
        { userId },
        { jobId: `summary-${userId}` },
      );
    });

    it('should not throw when the queue fails', async () => {
      queue.add.mockRejectedValue(new Error('redis down'));

      await expect(
        service.scheduleUpdate(userId, HISTORY_WINDOW + SUMMARY_BATCH_SIZE),
      ).resolves.toBeUndefined();
    });
  });

  describe('updateSummary', () => {
    it('should fold messages older than the window into the summary', async () => {
      const history = messages(HISTORY_WINDOW + SUMMARY_BATCH_SIZE);
      const older = history.slice(0, SUMMARY_BATCH_SIZE);
      summaryRepository.findOne.mockResolvedValue({
        userId,
        text: 'Old summary',
        summarizedUntil,
      });
      messageRepository.find.mockResolvedValue(history);

      await service.updateSummary(userId);

      expect(aiService.summarizeConversation).toHaveBeenCalledWith(
        'Old summary',
        older,
      );
      expect(summaryRepository.upsert).toHaveBeenCalledWith(
        {
          userId,
          text: 'New summary',
          summarizedUntil: older.at(-1)!.createdAt,
        },
        ['userId'],
      );
    });

    it('should do nothing when fewer than a batch of messages are outside the window', async () => {
      messageRepository.find.mockResolvedValue(
        messages(HISTORY_WINDOW + SUMMARY_BATCH_SIZE - 1),
      );

      await service.updateSummary(userId);

      expect(aiService.summarizeConversation).not.toHaveBeenCalled();
      expect(summaryRepository.upsert).not.toHaveBeenCalled();
    });

    it('should not save the summary when the chat was cleared meanwhile', async () => {
      messageRepository.find.mockResolvedValue(
        messages(HISTORY_WINDOW + SUMMARY_BATCH_SIZE),
      );
      messageRepository.exists.mockResolvedValue(false);

      await service.updateSummary(userId);

      expect(summaryRepository.upsert).not.toHaveBeenCalled();
    });
  });

  it('should delete the summary of the user', async () => {
    await service.deleteSummary(userId);

    expect(summaryRepository.delete).toHaveBeenCalledWith({ userId });
  });
});
