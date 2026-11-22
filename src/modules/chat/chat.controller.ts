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
import { Throttle } from '@nestjs/throttler';
import { Observable } from 'rxjs';

import { CHAT_MESSAGE_THROTTLE } from 'src/const/throttle-limits';
import { TraceCalls } from 'src/tracing/trace-calls.decorator';

import { GetUser } from '../auth/decorators';
import { UserDto } from '../user/dto';

import { ChatService } from './chat.service';
import { ChatHistoryQueryDto, ChatStreamEvent, SendMessageDto } from './dto';

@Controller('chat')
@TraceCalls()
export class ChatController {
  constructor(private readonly chatService: ChatService) {}

  @Get('history')
  async getChatHistory(
    @GetUser('id') userId: string,
    @Query() query: ChatHistoryQueryDto,
  ) {
    return this.chatService.getChatHistory(userId, query);
  }

  @Sse('message', { [METHOD_METADATA]: RequestMethod.POST })
  @Throttle(CHAT_MESSAGE_THROTTLE)
  sendMessage(
    @GetUser() user: UserDto,
    @Body() dto: SendMessageDto,
  ): Observable<ChatStreamEvent> {
    return this.chatService.processUserMessage(user, dto);
  }

  @Delete('clear')
  async clearHistory(@GetUser('id') userId: string) {
    return this.chatService.clearChatHistory(userId);
  }
}
