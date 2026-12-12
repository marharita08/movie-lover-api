import {
  Body,
  Controller,
  Delete,
  Get,
  Query,
  RequestMethod,
  Sse,
} from '@nestjs/common';
import { METHOD_METADATA } from '@nestjs/common/constants';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiProduces,
  ApiTags,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Observable } from 'rxjs';

import { CHAT_MESSAGE_THROTTLE } from 'src/const/throttle-limits';
import { ACCESS_TOKEN_AUTH } from 'src/swagger/setup-swagger';
import { TraceCalls } from 'src/tracing/trace-calls.decorator';

import { GetUser } from '../auth/decorators';
import { AuthUserDto } from '../auth/dto';

import { ChatService } from './chat.service';
import {
  ChatHistoryQueryDto,
  ChatHistoryResponseDto,
  ChatStreamEvent,
  ChatStreamEventType,
  ClearChatHistoryResponseDto,
  SendMessageDto,
} from './dto';

@ApiTags('chat')
@ApiBearerAuth(ACCESS_TOKEN_AUTH)
@Controller('chat')
@TraceCalls()
export class ChatController {
  constructor(private readonly chatService: ChatService) {}

  /** Returns the user's chat messages newest first, paginated; an empty history gets a welcome message. */
  @Get('history')
  async getChatHistory(
    @GetUser('id') userId: string,
    @Query() query: ChatHistoryQueryDto,
  ): Promise<ChatHistoryResponseDto> {
    return this.chatService.getChatHistory(userId, query);
  }

  /** Sends a message to the assistant and streams the reply as server-sent events. */
  @Sse('message', { [METHOD_METADATA]: RequestMethod.POST })
  @Throttle(CHAT_MESSAGE_THROTTLE)
  @ApiProduces('text/event-stream')
  @ApiOkResponse({
    description:
      'Stream of events: the saved user message, thinking, media cards, text deltas, then done or error.',
    content: {
      'text/event-stream': {
        schema: {
          type: 'object',
          required: ['type', 'data'],
          properties: {
            type: {
              type: 'string',
              enum: Object.values(ChatStreamEventType),
            },
            data: { type: 'object' },
          },
        },
      },
    },
  })
  sendMessage(
    @GetUser() user: AuthUserDto,
    @Body() dto: SendMessageDto,
  ): Observable<ChatStreamEvent> {
    return this.chatService.processUserMessage(user, dto);
  }

  /** Deletes all of the user's chat messages and the conversation summary. */
  @Delete('clear')
  async clearHistory(
    @GetUser('id') userId: string,
  ): Promise<ClearChatHistoryResponseDto> {
    return this.chatService.clearChatHistory(userId);
  }
}
