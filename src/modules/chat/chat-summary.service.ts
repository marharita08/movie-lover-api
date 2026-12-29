import { InjectQueue } from '@nestjs/bullmq';
import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Queue } from 'bullmq';
import { FindOptionsWhere, Raw, Repository } from 'typeorm';

import { ChatMessage, ChatSummary } from 'src/entities';
import { TraceCalls } from 'src/tracing/trace-calls.decorator';
import { describeError, errorStack } from 'src/utils';

import { AiService } from '../ai/ai.service';
import {
  HISTORY_WINDOW,
  MAX_UNSUMMARIZED_MESSAGES,
  SUMMARY_BATCH_SIZE,
} from '../ai/const/const';

import {
  CHAT_SUMMARY_JOB,
  CHAT_SUMMARY_QUEUE,
  ChatSummaryJobData,
  toChatSummaryJobId,
} from './const/chat-summary-queue';

export interface ConversationContext {
  summary: string | null;
  history: ChatMessage[];
}

@Injectable()
@TraceCalls()
export class ChatSummaryService {
  private readonly logger = new Logger(ChatSummaryService.name);

  constructor(
    @InjectRepository(ChatSummary)
    private readonly chatSummaryRepository: Repository<ChatSummary>,
    @InjectRepository(ChatMessage)
    private readonly chatMessageRepository: Repository<ChatMessage>,
    @InjectQueue(CHAT_SUMMARY_QUEUE)
    private readonly summaryQueue: Queue<ChatSummaryJobData>,
    private readonly aiService: AiService,
  ) {}

  /** Returns the stored summary and the newest non-error messages it does not cover, in chronological order. */
  async getConversationContext(userId: string): Promise<ConversationContext> {
    const summary = await this.chatSummaryRepository.findOne({
      where: { userId },
    });
    const history = await this.chatMessageRepository.find({
      where: this.unsummarizedWhere(userId, summary),
      order: { createdAt: 'DESC' },
      take: MAX_UNSUMMARIZED_MESSAGES,
    });

    return { summary: summary?.text ?? null, history: history.reverse() };
  }

  /** Queues a summary update once `unsummarizedCount` exceeds the history window by a full batch. */
  async scheduleUpdate(
    userId: string,
    unsummarizedCount: number,
  ): Promise<void> {
    if (unsummarizedCount - HISTORY_WINDOW < SUMMARY_BATCH_SIZE) {
      return;
    }

    try {
      await this.summaryQueue.add(
        CHAT_SUMMARY_JOB,
        { userId },
        { jobId: toChatSummaryJobId(userId) },
      );
    } catch (error) {
      this.logger.error(
        `Failed to queue summary update for ${userId}: ${describeError(error)}`,
        errorStack(error),
      );
    }
  }

  /** Folds the messages older than the history window into the stored summary. */
  async updateSummary(userId: string): Promise<void> {
    const summary = await this.chatSummaryRepository.findOne({
      where: { userId },
    });
    const messages = await this.chatMessageRepository.find({
      where: this.unsummarizedWhere(userId, summary),
      order: { createdAt: 'ASC' },
    });
    const older = messages.slice(0, -HISTORY_WINDOW);

    if (older.length < SUMMARY_BATCH_SIZE) {
      return;
    }

    const text = await this.aiService.summarizeConversation(
      summary?.text ?? null,
      older,
    );
    const lastSummarized = older[older.length - 1];
    const stillExists = await this.chatMessageRepository.exists({
      where: { id: lastSummarized.id },
    });

    if (!stillExists) {
      return;
    }

    await this.chatSummaryRepository.upsert(
      { userId, text, summarizedUntil: lastSummarized.createdAt },
      ['userId'],
    );
  }

  async deleteSummary(userId: string): Promise<void> {
    await this.chatSummaryRepository.delete({ userId });
  }

  private unsummarizedWhere(
    userId: string,
    summary: ChatSummary | null,
  ): FindOptionsWhere<ChatMessage> {
    return {
      userId,
      isError: false,
      ...(summary
        ? {
            createdAt: Raw(
              (alias) =>
                `date_trunc('milliseconds', ${alias}) > :summarizedUntil`,
              { summarizedUntil: summary.summarizedUntil },
            ),
          }
        : {}),
    };
  }
}
