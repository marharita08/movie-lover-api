export class UserPreferenceResponseDto {
  id: string;
  userId: string;
  /** Fact about the user's taste saved by the assistant from the chat. */
  text: string;
  createdAt: Date;
  updatedAt: Date;
}
