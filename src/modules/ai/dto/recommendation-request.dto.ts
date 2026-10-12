import { ChatMessage } from 'src/entities';

import { ListSummary } from '../../list/dto';

export interface RecommendationRequestDto {
  userId: string;
  lists: ListSummary[];
  history: ChatMessage[];
  previouslyRecommended: ReadonlySet<string>;
}
