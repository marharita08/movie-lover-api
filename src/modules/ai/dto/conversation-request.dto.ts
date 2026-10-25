import { ChatMessage, Language, UserPreference } from 'src/entities';

import { ListSummary } from '../../list/dto';

export interface TasteProfileContextDto {
  text: string;
  generatedAt: Date;
}

export interface ConversationRequestDto {
  userId: string;
  language: Language;
  lists: ListSummary[];
  summary: string | null;
  tasteProfile: TasteProfileContextDto | null;
  preferences: UserPreference[];
  history: ChatMessage[];
  previouslyRecommended: ReadonlySet<string>;
}
