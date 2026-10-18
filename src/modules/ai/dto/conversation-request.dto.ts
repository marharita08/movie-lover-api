import { ChatMessage, Language } from 'src/entities';

import { ListSummary } from '../../list/dto';

export interface ConversationRequestDto {
  userId: string;
  language: Language;
  lists: ListSummary[];
  summary: string | null;
  history: ChatMessage[];
  previouslyRecommended: ReadonlySet<string>;
}
