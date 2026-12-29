import { JobsOptions } from 'bullmq';

export const TASTE_PROFILE_QUEUE = 'taste-profile';

export const TASTE_PROFILE_JOB = 'regenerate-profile';

export const TASTE_PROFILE_DEBOUNCE_MS = 60_000;

export const TASTE_PROFILE_JOB_OPTIONS: JobsOptions = {
  attempts: 2,
  backoff: { type: 'exponential', delay: 30_000 },
  removeOnComplete: true,
  removeOnFail: true,
};

export interface TasteProfileJobData {
  userId: string;
}

export const toTasteProfileDeduplicationId = (userId: string) =>
  `profile-${userId}`;
