import { hashToken, isTokenHashMatch } from './hash-token';

describe('hashToken', () => {
  it('should return a 64-character hex SHA-256 hash', () => {
    expect(hashToken('token')).toMatch(/^[0-9a-f]{64}$/);
  });

  it('should return the same hash for the same token', () => {
    expect(hashToken('token')).toBe(hashToken('token'));
  });
});

describe('isTokenHashMatch', () => {
  it('should return true when the token matches the hash', () => {
    expect(isTokenHashMatch('token', hashToken('token'))).toBe(true);
  });

  it('should return false when the token does not match the hash', () => {
    expect(isTokenHashMatch('token', hashToken('other'))).toBe(false);
  });

  it('should return false when the hash is stored as plaintext', () => {
    expect(isTokenHashMatch('token', 'token')).toBe(false);
  });
});
