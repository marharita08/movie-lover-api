import { OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import { Job, UnrecoverableError } from 'bullmq';

import { TraceCalls } from 'src/tracing/trace-calls.decorator';

import { ListService } from './list.service';
import {
  LIST_PROCESSING_CONCURRENCY,
  LIST_PROCESSING_QUEUE,
  ListProcessingJobData,
} from './const/list-processing-queue';

@Processor(LIST_PROCESSING_QUEUE, { concurrency: LIST_PROCESSING_CONCURRENCY })
@TraceCalls()
export class ListProcessor extends WorkerHost {
  private readonly logger = new Logger(ListProcessor.name);

  constructor(private readonly listService: ListService) {
    super();
  }

  async process(job: Job<ListProcessingJobData>): Promise<void> {
    await this.listService.processList(job.data.listId, job.data.rows);
  }

  @OnWorkerEvent('failed')
  async onFailed(
    job: Job<ListProcessingJobData> | undefined,
    error: Error,
  ): Promise<void> {
    if (!job) {
      return;
    }

    const isFinalAttempt =
      error instanceof UnrecoverableError ||
      error.name === UnrecoverableError.name ||
      job.attemptsMade >= (job.opts.attempts ?? 1);

    if (!isFinalAttempt) {
      this.logger.warn(
        `List ${job.data.listId} processing attempt ${job.attemptsMade} failed, retrying: ${error.message}`,
      );
      return;
    }

    await this.listService.markProcessingFailed(job.data.listId, error.message);
  }
}
