import { escapeLikePattern, toWordMatchPattern } from './to-word-match-pattern';

describe('toWordMatchPattern', () => {
  it('should wrap a plain word in word boundaries', () => {
    expect(toWordMatchPattern('Marvel')).toBe('\\mMarvel\\M');
  });

  it('should escape regex characters and skip the end boundary after a non-word character', () => {
    expect(toWordMatchPattern('marvel cinematic universe (mcu)')).toBe(
      '\\mmarvel cinematic universe \\(mcu\\)',
    );
  });

  it('should trim the input', () => {
    expect(toWordMatchPattern('  time travel ')).toBe('\\mtime travel\\M');
  });
});

describe('escapeLikePattern', () => {
  it('should escape LIKE wildcards and backslashes', () => {
    expect(escapeLikePattern('100%_a\\b')).toBe('100\\%\\_a\\\\b');
  });
});
