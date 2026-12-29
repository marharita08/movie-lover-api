import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';

import { MAX_CHAT_MESSAGE_LENGTH, SendMessageDto } from './send-message.dto';

const validateMessage = (message: unknown) =>
  validate(plainToInstance(SendMessageDto, { message }));

describe('SendMessageDto', () => {
  it('should accept a regular message', async () => {
    await expect(validateMessage('Recommend a thriller')).resolves.toHaveLength(
      0,
    );
  });

  it.each([
    ['empty string', ''],
    ['non-string value', 123],
    ['too long message', 'a'.repeat(MAX_CHAT_MESSAGE_LENGTH + 1)],
  ])('should reject %s', async (_label, message) => {
    await expect(validateMessage(message)).resolves.not.toHaveLength(0);
  });
});
