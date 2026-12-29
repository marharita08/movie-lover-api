import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Job } from 'bullmq';

import { TraceCalls } from 'src/tracing/trace-calls.decorator';

import { ChatSummaryService } from './chat-summary.service';
import {
  CHAT_SUMMARY_QUEUE,
  ChatSummaryJobData,
} from './const/chat-summary-queue';

@Processor(CHAT_SUMMARY_QUEUE)
@TraceCalls()
export class ChatSummaryProcessor extends WorkerHost {
  constructor(private readonly chatSummaryService: ChatSummaryService) {
    super();
  }

  async process(job: Job<ChatSummaryJobData>): Promise<void> {
    await this.chatSummaryService.updateSummary(job.data.userId);
  }
}
