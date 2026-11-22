import { JobsOptions } from 'bullmq';

import { IMDBRow } from '../dto/imdb-row.dto';

export const LIST_PROCESSING_QUEUE = 'list-processing';

export const LIST_PROCESSING_JOB = 'process-list';

export const LIST_PROCESSING_CONCURRENCY = 2;

export const LIST_PROCESSING_JOB_LOST_ERROR =
  'Processing job was lost. Please upload the list again.';

export const LIST_PROCESSING_JOB_OPTIONS: JobsOptions = {
  attempts: 3,
  backoff: { type: 'exponential', delay: 30_000 },
  removeOnComplete: true,
  removeOnFail: true,
};

export interface ListProcessingJobData {
  listId: string;
  rows: IMDBRow[];
}
