import { RecommendationItemDto } from './recommendation-item.dto';

export interface AIRecommendationResponseDto {
  text: string;
  recommendations: RecommendationItemDto[];
}
