import { expect, it } from 'vitest';
import { isDocumentationUrl } from './isDocumentationUrl';

it.each(['https://example.test/a', 'HTTP://EXAMPLE.TEST', 'http://wiki/manual', ' https://example.test '])(
  'accepts %j',
  (value) => expect(isDocumentationUrl(value)).toBe(true),
);

it.each([
  '',
  'example.test',
  'https:example.test/a',
  'http:wiki/manual',
  'https://',
  'ftp://example.test',
  // eslint-disable-next-line no-script-url -- The kind of link that must be refused.
  'javascript:void(0)',
])('rejects %j', (value) => expect(isDocumentationUrl(value)).toBe(false));
