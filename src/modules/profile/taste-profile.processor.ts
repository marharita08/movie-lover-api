import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Job } from 'bullmq';

import { TraceCalls } from 'src/tracing/trace-calls.decorator';

import { TasteProfileService } from './taste-profile.service';
import {
  TASTE_PROFILE_QUEUE,
  TasteProfileJobData,
} from './const/taste-profile-queue';

@Processor(TASTE_PROFILE_QUEUE)
@TraceCalls()
export class TasteProfileProcessor extends WorkerHost {
  constructor(private readonly tasteProfileService: TasteProfileService) {
    super();
  }

  async process(job: Job<TasteProfileJobData>): Promise<void> {
    await this.tasteProfileService.regenerate(job.data.userId);
  }
}
