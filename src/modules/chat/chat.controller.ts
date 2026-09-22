import { Body, Controller, Delete, Get, Post, Query } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';

import { CHAT_MESSAGE_THROTTLE } from 'src/const/throttle-limits';

import { GetUser } from '../auth/decorators';
import { UserDto } from '../user/dto';

import { ChatService } from './chat.service';
import { ChatHistoryQueryDto, SendMessageDto } from './dto';

@Controller('chat')
export class ChatController {
  constructor(private readonly chatService: ChatService) {}

  @Get('history')
  async getChatHistory(
    @GetUser('id') userId: string,
    @Query() query: ChatHistoryQueryDto,
  ) {
    return this.chatService.getChatHistory(userId, query);
  }

  @Post('message')
  @Throttle(CHAT_MESSAGE_THROTTLE)
  async sendMessage(@GetUser() user: UserDto, @Body() dto: SendMessageDto) {
    return this.chatService.processUserMessage(user, dto);
  }

  @Delete('clear')
  async clearHistory(@GetUser('id') userId: string) {
    return this.chatService.clearChatHistory(userId);
  }
}
