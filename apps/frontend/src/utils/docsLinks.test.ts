import { describe, expect, it } from 'vitest';
import { installedDocsPath, publicDocsUrl } from './docsLinks';

describe('docs links', () => {
  it.each([
    ['en', 'en'],
    ['de', 'de'],
    ['DE', 'de'],
    ['fr', 'en'],
    ['', 'en'],
    [undefined, 'en'],
  ])('for the language %j open the %s page', (language, expected) => {
    expect(installedDocsPath('installation/updating', language)).toBe(`/docs/#/${expected}/installation/updating`);
    expect(publicDocsUrl('installation/updating', language)).toBe(
      `https://docs.attraccess.com/#/${expected}/installation/updating`,
    );
  });
});
