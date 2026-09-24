import { JobsOptions } from 'bullmq';

export const LIST_PROCESSING_QUEUE = 'list-processing';

export const LIST_PROCESSING_JOB = 'process-list';

export const LIST_PROCESSING_CONCURRENCY = 2;

export const LIST_PROCESSING_JOB_OPTIONS: JobsOptions = {
  attempts: 3,
  backoff: { type: 'exponential', delay: 30_000 },
  removeOnComplete: true,
  removeOnFail: true,
};

export interface ListProcessingJobData {
  listId: string;
}
