import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { ChatMessage, ChatSummary } from 'src/entities';

import { AiModule } from '../ai/ai.module';
import { ListModule } from '../list/list.module';
import { ProfileModule } from '../profile/profile.module';
import { UserPreferenceModule } from '../user-preference/user-preference.module';

import { ChatController } from './chat.controller';
import { ChatService } from './chat.service';
import { ChatSummaryProcessor } from './chat-summary.processor';
import { ChatSummaryService } from './chat-summary.service';
import {
  CHAT_SUMMARY_JOB_OPTIONS,
  CHAT_SUMMARY_QUEUE,
} from './const/chat-summary-queue';

@Module({
  imports: [
    TypeOrmModule.forFeature([ChatMessage, ChatSummary]),
    BullModule.registerQueue({
      name: CHAT_SUMMARY_QUEUE,
      defaultJobOptions: CHAT_SUMMARY_JOB_OPTIONS,
    }),
    AiModule,
    ListModule,
    ProfileModule,
    UserPreferenceModule,
  ],
  controllers: [ChatController],
  providers: [ChatService, ChatSummaryService, ChatSummaryProcessor],
})
export class ChatModule {}
