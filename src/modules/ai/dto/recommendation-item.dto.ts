import { MediaType } from 'src/entities';

export interface RecommendationItemDto {
  tmdbId: number;
  type: MediaType;
  reason: string;
}
