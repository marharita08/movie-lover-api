import {
  GoogleGenerativeAI,
  GoogleGenerativeAIFetchError,
} from '@google/generative-ai';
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

import { geminiConfig } from 'src/config';
import { messageAuthorToRole } from 'src/const/message-author-to-role';
import { TranslationKeys } from 'src/const/translations/keys';
import { ChatMessage, MediaType, MessageAuthor } from 'src/entities';

import { ListSummary } from '../list/dto';
import { TranslationService } from '../translation/translation.service';

import {
  GeminiModel,
  GENERATE_TIMEOUT_MS,
  MAX_LIST_NAME_LENGTH,
  RETRIES_PER_MODEL,
  RETRY_BASE_DELAY_MS,
  RETRY_MAX_DELAY_MS,
  RETRYABLE_STATUSES,
} from './const/const';
import { AIRecommendationItemDto } from './dto/ai-recommendation-item.dto';
import { AIRecommendationResponseDto } from './dto/ai-recommendation-response.dto';
import {
  JSON_SEPARATOR,
  LISTS_CONTEXT,
  NO_LISTS_CONTEXT,
  RECOMMENDATIONS_PROMPT,
} from './prompts/recommendations.prompt';

interface ModelConfig {
  name: string;
  instance: ReturnType<GoogleGenerativeAI['getGenerativeModel']>;
}

@Injectable()
export class AiService {
  private readonly logger = new Logger(AiService.name);
  private models: ModelConfig[];

  constructor(
    private readonly i18n: TranslationService,
    @Inject(geminiConfig.KEY)
    private readonly config: ConfigType<typeof geminiConfig>,
  ) {
    const genAI = new GoogleGenerativeAI(config.apiKey);

    const modelOptions = {
      generationConfig: {
        temperature: 0.7,
        topP: 0.8,
        topK: 40,
      },
      tools: [{ google_search: {} } as any],
    };

    this.models = [
      {
        name: GeminiModel.FLASH,
        instance: genAI.getGenerativeModel({
          model: GeminiModel.FLASH,
          ...modelOptions,
        }),
      },
      {
        name: GeminiModel.FLASH_LITE,
        instance: genAI.getGenerativeModel({
          model: GeminiModel.FLASH_LITE,
          ...modelOptions,
        }),
      },
    ];
  }

  async getRecommendations(
    userLists: ListSummary[],
    chatHistory: ChatMessage[] = [],
  ): Promise<AIRecommendationResponseDto> {
    const systemPrompt = this.buildSystemPrompt(userLists);
    const conversationHistory = this.buildConversationHistory(chatHistory);

    const fullText = await this.generateContentWithFallback(
      conversationHistory,
      systemPrompt,
    );

    return this.parseResponse(fullText);
  }

  private async generateContentWithFallback(
    contents: Array<{ role: string; parts: Array<any> }>,
    systemInstruction: string,
  ): Promise<string> {
    let lastError: HttpException | undefined;

    for (const model of this.models) {
      this.logger.debug(`Trying model: ${model.name}`);

      for (let attempt = 1; attempt <= RETRIES_PER_MODEL; attempt++) {
        try {
          const text = await this.generateWithTimeout(
            model,
            contents,
            systemInstruction,
          );
          this.logger.debug(
            `Success on model=${model.name} attempt=${attempt}`,
          );
          return text;
        } catch (error) {
          const mapped = this.mapGeminiError(error, model.name);
          lastError = mapped;

          const isRetryable = this.isRetryableError(error);
          const isLastAttempt = attempt === RETRIES_PER_MODEL;

          if (!isRetryable || isLastAttempt) {
            this.logger.warn(
              `Model ${model.name} exhausted (retryable=${isRetryable}, attempt=${attempt}).`,
            );
            break;
          }

          const delay = this.calcDelay(attempt);
          this.logger.warn(
            `Model ${model.name} attempt=${attempt} failed — retrying in ${delay}ms`,
          );
          await this.sleep(delay);
        }
      }
    }

    throw (
      lastError ??
      new InternalServerErrorException(
        this.i18n.t(TranslationKeys.ERROR_AI_UNEXPECTED_ERROR),
      )
    );
  }

  private async generateWithTimeout(
    model: ModelConfig,
    contents: Array<{ role: string; parts: Array<any> }>,
    systemInstruction: string,
  ): Promise<string> {
    let timeoutHandle: NodeJS.Timeout | undefined;

    const generatePromise = model.instance.generateContent({
      contents,
      systemInstruction,
    });

    const timeoutPromise = new Promise<never>((_, reject) => {
      timeoutHandle = setTimeout(
        () =>
          reject(
            new GoogleGenerativeAIFetchError(
              `Request to ${model.name} timed out after ${GENERATE_TIMEOUT_MS}ms`,
              HttpStatus.SERVICE_UNAVAILABLE,
              'timeout',
            ),
          ),
        GENERATE_TIMEOUT_MS,
      );
    });

    try {
      const result = await Promise.race([generatePromise, timeoutPromise]);
      return result.response.text();
    } finally {
      clearTimeout(timeoutHandle);
    }
  }

  private calcDelay(attempt: number): number {
    const base = RETRY_BASE_DELAY_MS * 2 ** (attempt - 1);
    const jitter = Math.random() * 500;
    return Math.min(base + jitter, RETRY_MAX_DELAY_MS);
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  private isRetryableError(error: unknown): boolean {
    if (error instanceof GoogleGenerativeAIFetchError) {
      return RETRYABLE_STATUSES.has(error.status as HttpStatus);
    }
    return false;
  }

  private mapGeminiError(error: unknown, modelName: string): HttpException {
    if (error instanceof GoogleGenerativeAIFetchError) {
      const status = error.status;

      if (status === HttpStatus.TOO_MANY_REQUESTS) {
        this.logger.warn(`[${modelName}] Rate limit exceeded`);
        return new HttpException(
          this.i18n.t(TranslationKeys.ERROR_AI_RATE_LIMIT),
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }

      if (status === HttpStatus.BAD_REQUEST) {
        const isSafetyBlock = error.message?.toLowerCase().includes('safety');
        if (isSafetyBlock) {
          this.logger.warn(`[${modelName}] Request blocked by safety filters`);
          return new BadRequestException(
            this.i18n.t(TranslationKeys.ERROR_AI_SAFETY_BLOCK),
          );
        }
        this.logger.error(`[${modelName}] Bad request`, error.message);
        return new InternalServerErrorException(
          this.i18n.t(TranslationKeys.ERROR_AI_SERVICE_UNAVAILABLE),
        );
      }

      if (
        status === HttpStatus.UNAUTHORIZED ||
        status === HttpStatus.FORBIDDEN
      ) {
        this.logger.error(
          `[${modelName}] Auth error (${status}) — check GEMINI_API_KEY`,
        );
        return new InternalServerErrorException(
          this.i18n.t(TranslationKeys.ERROR_AI_SERVICE_UNAVAILABLE),
        );
      }

      if (
        status === HttpStatus.INTERNAL_SERVER_ERROR ||
        status === HttpStatus.SERVICE_UNAVAILABLE
      ) {
        this.logger.error(`[${modelName}] Server error (${status})`);
        return new ServiceUnavailableException(
          this.i18n.t(TranslationKeys.ERROR_AI_SERVICE_UNAVAILABLE),
        );
      }

      this.logger.error(
        `[${modelName}] Unhandled error (${status})`,
        error.message,
      );
      return new InternalServerErrorException(
        this.i18n.t(TranslationKeys.ERROR_AI_UNEXPECTED_ERROR),
      );
    }

    this.logger.error(`[${modelName}] Unexpected error`, error);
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

  private buildConversationHistory(
    chatHistory: ChatMessage[],
  ): Array<{ role: string; parts: Array<{ text: string }> }> {
    return chatHistory.map((message) => {
      let messageText = message.text;

      if (
        message.author === MessageAuthor.ASSISTANT &&
        message.mediaItems &&
        message.mediaItems.length > 0
      ) {
        const recommendationsList = message.mediaItems
          .map((item) => `- ${item.title} (${item.type})`)
          .join('\n');

        messageText += `\n\nRecommended:\n${recommendationsList}`;
      }

      return {
        role: messageAuthorToRole[message.author],
        parts: [{ text: messageText }],
      };
    });
  }

  private parseResponse(fullText: string): AIRecommendationResponseDto {
    const separatorIndex = fullText.indexOf(JSON_SEPARATOR);

    if (separatorIndex === -1) {
      this.logger.warn(
        'Response does not contain expected separator, returning text-only response',
      );
      return { text: fullText.trim(), recommendations: [] };
    }

    const textResponse = fullText.slice(0, separatorIndex).trim();
    const jsonPart = fullText
      .slice(separatorIndex + JSON_SEPARATOR.length)
      .trim();

    try {
      const cleanJson = jsonPart
        .replace(/```(?:json)?\s*([\s\S]*?)\s*```/, '$1')
        .trim();
      const parsed = JSON.parse(cleanJson) as unknown[];

      return {
        text: textResponse,
        recommendations: this.validateRecommendations(parsed),
      };
    } catch (error) {
      this.logger.error('Error parsing AI response JSON', error);
      throw new InternalServerErrorException(
        this.i18n.t(TranslationKeys.ERROR_AI_RESPONSE_PARSE_FAILED),
      );
    }
  }

  private validateRecommendations(
    recommendations: any[],
  ): AIRecommendationItemDto[] {
    if (!Array.isArray(recommendations)) {
      throw new Error('Recommendations is not an array');
    }

    return recommendations.map((rec, index) => {
      if (!rec.title || !rec.type) {
        throw new Error(
          `Invalid recommendation at index ${index}: missing required fields`,
        );
      }

      if (rec.type !== MediaType.MOVIE && rec.type !== MediaType.TV) {
        this.logger.warn(
          `Invalid media type "${rec.type}" at index ${index}, defaulting to movie`,
        );
        rec.type = MediaType.MOVIE;
      }

      return {
        title: rec.title,
        original_title: rec.original_title || rec.title,
        year: rec.year || null,
        type: rec.type as MediaType,
      };
    });
  }
}
