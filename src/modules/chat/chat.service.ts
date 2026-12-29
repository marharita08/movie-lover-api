import { HttpException, Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Observable } from 'rxjs';
import { IsNull, Not, Repository } from 'typeorm';

import { TranslationKeys } from 'src/const/translations/keys';
import {
  ChatMessage,
  MediaItemRecommendation,
  MessageAuthor,
} from 'src/entities';
import { PaginatedResponseDto } from 'src/modules/tmdb/dto';
import { TranslationService } from 'src/modules/translation/translation.service';
import { TraceCalls } from 'src/tracing/trace-calls.decorator';
import { describeError, errorStack } from 'src/utils';

import { AiService } from '../ai/ai.service';
import {
  AiStreamEvent,
  AiStreamEventType,
} from '../ai/dto/ai-stream-event.dto';
import { toMediaKey } from '../ai/utils/media-key';
import { ListService } from '../list/list.service';
import { TasteProfileService } from '../profile/taste-profile.service';
import { UserDto } from '../user/dto';
import { UserPreferenceService } from '../user-preference/user-preference.service';

import { ChatSummaryService } from './chat-summary.service';
import {
  ChatHistoryQueryDto,
  ChatStreamEvent,
  ChatStreamEventType,
  SendMessageDto,
} from './dto';

const AI_EVENT_TYPES: Record<AiStreamEventType, ChatStreamEventType> = {
  [AiStreamEventType.THINKING]: ChatStreamEventType.THINKING,
  [AiStreamEventType.MEDIA]: ChatStreamEventType.MEDIA,
  [AiStreamEventType.DELTA]: ChatStreamEventType.DELTA,
};

@Injectable()
@TraceCalls()
export class ChatService {
  private readonly logger = new Logger(ChatService.name);

  constructor(
    private readonly aiService: AiService,
    private readonly listService: ListService,
    private readonly chatSummaryService: ChatSummaryService,
    private readonly tasteProfileService: TasteProfileService,
    private readonly userPreferenceService: UserPreferenceService,
    @InjectRepository(ChatMessage)
    private readonly chatMessageRepository: Repository<ChatMessage>,
    private readonly i18n: TranslationService,
  ) {}

  /** Streams the saved user message, the reply events and the saved assistant message. */
  processUserMessage(
    user: UserDto,
    messageDto: SendMessageDto,
  ): Observable<ChatStreamEvent> {
    return new Observable<ChatStreamEvent>((subscriber) => {
      void this.streamConversation(user, messageDto.message, (event) =>
        subscriber.next(event),
      ).finally(() => subscriber.complete());
    });
  }

  async getChatHistory(
    userId: string,
    query: ChatHistoryQueryDto,
  ): Promise<PaginatedResponseDto<ChatMessage>> {
    const { page = 1, limit = 20 } = query;

    const totalResults = await this.chatMessageRepository.count({
      where: { userId },
    });

    if (totalResults === 0) {
      const welcomeMessageText: string = this.i18n.t(
        TranslationKeys.CHAT_WELCOME_MESSAGE,
      );
      const welcomeMessage = this.chatMessageRepository.create({
        userId,
        text: welcomeMessageText,
        author: MessageAuthor.ASSISTANT,
        mediaItems: null,
      });
      await this.chatMessageRepository.save(welcomeMessage);

      return {
        page: 1,
        results: [welcomeMessage],
        totalPages: 1,
        totalResults: 1,
      };
    }

    const skip = (page - 1) * limit;

    const results = await this.chatMessageRepository.find({
      where: { userId },
      order: { createdAt: 'DESC' },
      skip,
      take: limit,
    });

    const totalPages = Math.ceil(totalResults / limit);

    return {
      page,
      results,
      totalPages,
      totalResults,
    };
  }

  async clearChatHistory(userId: string) {
    const result = await this.chatMessageRepository.delete({ userId });
    await this.chatSummaryService.deleteSummary(userId);
    return result;
  }

  private async streamConversation(
    user: UserDto,
    message: string,
    emit: (event: ChatStreamEvent) => void,
  ): Promise<void> {
    let isUserMessageSaved = false;

    try {
      const [userLists, previouslyRecommended, tasteProfile, preferences] =
        await Promise.all([
          this.listService.findCompletedListSummaries(user.id),
          this.getRecommendedKeys(user.id),
          this.tasteProfileService.findOne(user.id),
          this.userPreferenceService.findAll(user.id),
        ]);

      const userChatMessage = await this.chatMessageRepository.save(
        this.chatMessageRepository.create({
          userId: user.id,
          text: message,
          author: MessageAuthor.USER,
          mediaItems: null,
        }),
      );
      isUserMessageSaved = true;
      emit({ type: ChatStreamEventType.USER_MESSAGE, data: userChatMessage });

      const { summary, history } =
        await this.chatSummaryService.getConversationContext(user.id);

      const reply = await this.aiService.streamReply(
        {
          userId: user.id,
          language: user.language,
          lists: userLists,
          summary,
          tasteProfile,
          preferences,
          history,
          previouslyRecommended,
        },
        (event) => emit(this.toStreamEvent(event)),
      );

      const assistantMessage = await this.saveAssistantMessage(
        user.id,
        reply.text,
        reply.mediaItems,
        reply.isError,
      );
      emit({ type: ChatStreamEventType.DONE, data: assistantMessage });

      await this.chatSummaryService.scheduleUpdate(user.id, history.length + 1);
    } catch (error) {
      const text =
        error instanceof HttpException
          ? error.message
          : this.i18n.t(TranslationKeys.ERROR_AI_UNEXPECTED_ERROR);

      if (!(error instanceof HttpException)) {
        this.logger.error(
          `Failed to process chat message: ${describeError(error)}`,
          errorStack(error),
        );
      }

      const chatMessage = isUserMessageSaved
        ? await this.saveErrorMessage(user.id, text)
        : null;

      emit({
        type: ChatStreamEventType.ERROR,
        data: { message: text, chatMessage },
      });
    }
  }

  private toStreamEvent(event: AiStreamEvent): ChatStreamEvent {
    const { type, ...data } = event;
    return { type: AI_EVENT_TYPES[type], data };
  }

  private saveAssistantMessage(
    userId: string,
    text: string,
    mediaItems: MediaItemRecommendation[] | null,
    isError: boolean,
  ): Promise<ChatMessage> {
    return this.chatMessageRepository.save(
      this.chatMessageRepository.create({
        userId,
        text,
        author: MessageAuthor.ASSISTANT,
        mediaItems,
        isError,
      }),
    );
  }

  private async saveErrorMessage(
    userId: string,
    text: string,
  ): Promise<ChatMessage | null> {
    try {
      return await this.saveAssistantMessage(userId, text, null, true);
    } catch (error) {
      this.logger.error(
        `Failed to save the error message: ${describeError(error)}`,
        errorStack(error),
      );
      return null;
    }
  }

  private async getRecommendedKeys(userId: string): Promise<Set<string>> {
    const messages = await this.chatMessageRepository.find({
      where: {
        userId,
        author: MessageAuthor.ASSISTANT,
        mediaItems: Not(IsNull()),
      },
      select: { id: true, mediaItems: true },
    });

    return new Set(
      messages.flatMap((chatMessage) =>
        (chatMessage.mediaItems ?? [])
          .filter((item) => !item.inLibrary)
          .map((item) => toMediaKey(item.type, item.id)),
      ),
    );
  }
}
