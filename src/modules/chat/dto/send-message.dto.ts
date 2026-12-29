import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

export const MAX_CHAT_MESSAGE_LENGTH = 1000;

export class SendMessageDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(MAX_CHAT_MESSAGE_LENGTH)
  message: string;
}
