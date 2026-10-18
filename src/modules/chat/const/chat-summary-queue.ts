import { JobsOptions } from 'bullmq';

export const CHAT_SUMMARY_QUEUE = 'chat-summary';

export const CHAT_SUMMARY_JOB = 'update-summary';

export const CHAT_SUMMARY_JOB_OPTIONS: JobsOptions = {
  attempts: 2,
  backoff: { type: 'exponential', delay: 30_000 },
  removeOnComplete: true,
  removeOnFail: true,
};

export interface ChatSummaryJobData {
  userId: string;
}

export const toChatSummaryJobId = (userId: string) => `summary-${userId}`;
