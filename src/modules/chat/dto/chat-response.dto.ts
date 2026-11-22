import { MediaType, MessageAuthor } from 'src/entities';

export class MediaItemRecommendationDto {
  type: MediaType;
  /** TMDB id of the movie or TV show. */
  id: number;
  title: string;
  posterPath: string | null;
  /** Why the assistant picked this title. */
  reason?: string;
  /** Whether the title is already in one of the user's lists. */
  inLibrary?: boolean;
}

export class ChatMessageDto {
  id: string;
  text: string;
  author: MessageAuthor;
  userId: string;
  /** Cards attached to an assistant reply, or null when there are none. */
  mediaItems: MediaItemRecommendationDto[] | null;
  isError: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export class ChatHistoryResponseDto {
  page: number;
  results: ChatMessageDto[];
  totalPages: number;
  totalResults: number;
}

export class ClearChatHistoryResponseDto {
  /** Number of deleted messages. */
  affected?: number | null;
}
