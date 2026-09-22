import { createHash, timingSafeEqual } from 'crypto';

export const hashToken = (token: string): string =>
  createHash('sha256').update(token).digest('hex');

export const isTokenHashMatch = (
  token: string,
  expectedHash: string,
): boolean => {
  const actual = Buffer.from(hashToken(token));
  const expected = Buffer.from(expectedHash);

  return actual.length === expected.length && timingSafeEqual(actual, expected);
};
