import { ChatMessage, MediaItemRecommendation } from 'src/entities';

const formatCards = (label: string, items: MediaItemRecommendation[]) =>
  items.length > 0
    ? `\n\n${label}:\n${items
        .map((item) => `- ${item.title} (${item.type}, TMDB id ${item.id})`)
        .join('\n')}`
    : '';

/** Returns the assistant message text followed by its cards, split into recommended and library titles. */
export const formatAssistantMessage = (message: ChatMessage): string => {
  const items = message.mediaItems ?? [];

  return (
    message.text +
    formatCards(
      'Recommended',
      items.filter((item) => !item.inLibrary),
    ) +
    formatCards(
      'From your lists',
      items.filter((item) => item.inLibrary),
    )
  );
};
