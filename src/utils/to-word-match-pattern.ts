const REGEX_SPECIAL_CHARS = /[.*+?^${}()|[\]\\]/g;
const WORD_CHAR = /\w/;

/** Builds a PostgreSQL regex that matches `text` as whole words, with `\m`/`\M` added only next to word characters. */
export const toWordMatchPattern = (text: string): string => {
  const value = text.trim();
  const escaped = value.replace(REGEX_SPECIAL_CHARS, '\\$&');
  const start = WORD_CHAR.test(value.charAt(0)) ? '\\m' : '';
  const end = WORD_CHAR.test(value.charAt(value.length - 1)) ? '\\M' : '';
  return `${start}${escaped}${end}`;
};

/** Escapes `%`, `_` and `\` so `text` is matched literally inside a LIKE pattern. */
export const escapeLikePattern = (text: string): string =>
  text.replace(/[\\%_]/g, '\\$&');
