import { MediaItemRecommendation } from 'src/entities';

export enum AiStreamEventType {
  THINKING = 'thinking',
  MEDIA = 'media',
  DELTA = 'delta',
}

export type AiStreamEvent =
  | { type: AiStreamEventType.THINKING; text: string }
  | { type: AiStreamEventType.MEDIA; items: MediaItemRecommendation[] }
  | { type: AiStreamEventType.DELTA; text: string };

export interface AiReplyDto {
  text: string;
  mediaItems: MediaItemRecommendation[] | null;
  isError: boolean;
}
