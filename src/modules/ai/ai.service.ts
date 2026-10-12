import { AIMessage, BaseMessage, HumanMessage } from '@langchain/core/messages';
import type { ClientTool } from '@langchain/core/tools';
import { ChatGoogle } from '@langchain/google';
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
  createAgent,
  modelCallLimitMiddleware,
  modelFallbackMiddleware,
  modelRetryMiddleware,
} from 'langchain';

import { geminiConfig } from 'src/config';
import { TranslationKeys } from 'src/const/translations/keys';
import { ChatMessage, MessageAuthor } from 'src/entities';

import { ListSummary } from '../list/dto';
import { LibraryToolsService } from '../list/library-tools.service';
import { TranslationService } from '../translation/translation.service';

import {
  AGENT_DEADLINE_MS,
  AGENT_MODEL_CALL_LIMIT,
  AGENT_RECURSION_LIMIT,
  GeminiModel,
  MAX_LIST_NAME_LENGTH,
  RETRIES_PER_MODEL,
  RETRY_BACKOFF_FACTOR,
  RETRY_BASE_DELAY_MS,
  RETRY_MAX_DELAY_MS,
  RETRYABLE_STATUSES,
} from './const/const';
import { AIRecommendationResponseDto } from './dto/ai-recommendation-response.dto';
import { RecommendationItemDto } from './dto/recommendation-item.dto';
import { RecommendationRequestDto } from './dto/recommendation-request.dto';
import {
  LISTS_CONTEXT,
  NO_LISTS_CONTEXT,
  RECOMMENDATIONS_PROMPT,
} from './prompts/recommendations.prompt';
import { LibraryAgentToolsService } from './tools/library-agent-tools.service';
import { RecommendationCollector } from './tools/recommendation-collector';
import { SeenMediaTracker } from './tools/seen-media-tracker';
import { TmdbAgentToolsService } from './tools/tmdb-agent-tools.service';
import { toMediaKey } from './utils/media-key';

const ABORT_ERROR_NAMES = new Set(['AbortError', 'TimeoutError']);

@Injectable()
export class AiService {
  private readonly logger = new Logger(AiService.name);
  private readonly primaryModel: ChatGoogle;
  private readonly fallbackModel: ChatGoogle;

  constructor(
    private readonly i18n: TranslationService,
    @Inject(geminiConfig.KEY)
    private readonly config: ConfigType<typeof geminiConfig>,
    private readonly tmdbAgentTools: TmdbAgentToolsService,
    private readonly libraryAgentTools: LibraryAgentToolsService,
    private readonly libraryToolsService: LibraryToolsService,
  ) {
    this.primaryModel = this.createModel(GeminiModel.FLASH);
    this.fallbackModel = this.createModel(GeminiModel.FLASH_LITE);
  }

  async getRecommendations(
    request: RecommendationRequestDto,
  ): Promise<AIRecommendationResponseDto> {
    const tracker = new SeenMediaTracker();
    const collector = new RecommendationCollector(
      tracker,
      request.previouslyRecommended,
      (tmdbIds) => this.findLibraryKeys(request.userId, tmdbIds),
    );

    const tools: ClientTool[] = [
      ...this.libraryAgentTools.createTools(request.userId, tracker),
      ...this.tmdbAgentTools.createTools(tracker),
      collector.createTool(),
    ];

    const agent = createAgent({
      model: this.primaryModel,
      tools,
      systemPrompt: this.buildSystemPrompt(request.lists),
      middleware: [
        modelCallLimitMiddleware({
          runLimit: AGENT_MODEL_CALL_LIMIT,
          exitBehavior: 'error',
        }),
        modelFallbackMiddleware(this.fallbackModel),
        modelRetryMiddleware({
          maxRetries: RETRIES_PER_MODEL,
          retryOn: (error) => this.isRetryableError(error),
          backoffFactor: RETRY_BACKOFF_FACTOR,
          initialDelayMs: RETRY_BASE_DELAY_MS,
          maxDelayMs: RETRY_MAX_DELAY_MS,
          jitter: true,
          onFailure: 'error',
        }),
      ],
    });

    try {
      const result = await agent.invoke(
        { messages: this.buildConversationHistory(request.history) },
        {
          signal: AbortSignal.timeout(AGENT_DEADLINE_MS),
          recursionLimit: AGENT_RECURSION_LIMIT,
        },
      );

      return this.buildResponse(result.messages, collector.recommendations);
    } catch (error) {
      const recommendations = collector.recommendations;

      if (recommendations.length > 0) {
        this.logger.warn(
          'Agent failed after submitting recommendations, returning them with default text',
          error,
        );
        return {
          text: this.i18n.t(TranslationKeys.CHAT_RECOMMENDATIONS_DEFAULT_TEXT),
          recommendations,
        };
      }

      throw this.mapAgentError(error);
    }
  }

  private createModel(model: GeminiModel): ChatGoogle {
    return new ChatGoogle({
      model,
      apiKey: this.config.apiKey,
      temperature: 0.7,
      topP: 0.8,
      topK: 40,
      maxRetries: 0,
    });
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

  private buildResponse(
    messages: BaseMessage[],
    recommendations: RecommendationItemDto[],
  ): AIRecommendationResponseDto {
    const lastMessage = messages.at(-1);
    const text =
      lastMessage && AIMessage.isInstance(lastMessage)
        ? lastMessage.text.trim()
        : '';

    if (text) {
      return { text, recommendations };
    }

    if (recommendations.length > 0) {
      return {
        text: this.i18n.t(TranslationKeys.CHAT_RECOMMENDATIONS_DEFAULT_TEXT),
        recommendations,
      };
    }

    this.logger.error('Agent finished without a text reply');
    throw new InternalServerErrorException(
      this.i18n.t(TranslationKeys.ERROR_AI_UNEXPECTED_ERROR),
    );
  }

  private getStatusCode(error: unknown): number | undefined {
    if (error && typeof error === 'object' && 'statusCode' in error) {
      const { statusCode } = error;
      return typeof statusCode === 'number' ? statusCode : undefined;
    }
    return undefined;
  }

  private isRetryableError(error: unknown): boolean {
    const status = this.getStatusCode(error);
    return status !== undefined && RETRYABLE_STATUSES.has(status);
  }

  private mapAgentError(error: unknown): HttpException {
    const name = error instanceof Error ? error.name : undefined;
    const message = error instanceof Error ? error.message : '';
    const status = this.getStatusCode(error);

    if (name === 'PromptBlockedError') {
      this.logger.warn('Request blocked by safety filters');
      return new BadRequestException(
        this.i18n.t(TranslationKeys.ERROR_AI_SAFETY_BLOCK),
      );
    }

    if (name && ABORT_ERROR_NAMES.has(name)) {
      this.logger.error(`Agent timed out after ${AGENT_DEADLINE_MS}ms`);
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

    this.logger.error('Unexpected agent error', error);
    return new InternalServerErrorException(
      this.i18n.t(TranslationKeys.ERROR_AI_UNEXPECTED_ERROR),
    );
  }

  private buildSystemPrompt(userLists: ListSummary[]): string {
    const today = new Date().toISOString().split('T')[0];

    const totalItems = userLists.reduce((sum, l) => sum + l.totalItems, 0);

    const listsContext =
      userLists.length > 0
        ? LISTS_CONTEXT.replace('{{LISTS_COUNT}}', userLists.length.toString())
            .replace('{{TOTAL_ITEMS}}', totalItems.toString())
            .replace('{{LISTS_NAMES}}', () =>
              userLists
                .map(
                  (l) =>
                    `- "${this.sanitizeListName(l.name)}" (${l.totalItems} items)`,
                )
                .join('\n'),
            )
        : NO_LISTS_CONTEXT;

    return RECOMMENDATIONS_PROMPT.replace(
      '{{LISTS_CONTEXT}}',
      () => listsContext,
    ).replace('{{CURRENT_DATE}}', today);
  }

  private sanitizeListName(name: string): string {
    return name
      .replace(/["\p{Cc}]/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, MAX_LIST_NAME_LENGTH);
  }

  private buildConversationHistory(chatHistory: ChatMessage[]): BaseMessage[] {
    return chatHistory.map((message) => {
      if (message.author === MessageAuthor.USER) {
        return new HumanMessage(message.text);
      }

      let messageText = message.text;

      if (message.mediaItems && message.mediaItems.length > 0) {
        const recommendationsList = message.mediaItems
          .map((item) => `- ${item.title} (${item.type}, TMDB id ${item.id})`)
          .join('\n');

        messageText += `\n\nRecommended:\n${recommendationsList}`;
      }

      return new AIMessage(messageText);
    });
  }
}
