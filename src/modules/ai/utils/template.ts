/** Replaces `{{KEY}}` placeholders in one pass, so inserted values are never re-scanned. */
export const fillTemplate = (
  template: string,
  values: Record<string, string>,
): string =>
  template.replace(/\{\{(\w+)\}\}/g, (placeholder, key: string) =>
    key in values ? values[key] : placeholder,
  );
