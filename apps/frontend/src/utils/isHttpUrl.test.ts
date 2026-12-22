import { describe, expect, it } from 'vitest';
import { isHttpUrl } from './isHttpUrl';

describe('isHttpUrl', () => {
  it.each(['https://example.com/a', 'HTTP://EXAMPLE.COM', 'http://192.168.1.5/m.pdf', 'http://wiki/manual'])(
    'accepts %s',
    (value) => expect(isHttpUrl(value)).toBe(true),
  );

  it.each([
    '',
    'example.com',
    '/resources/1',
    '//example.com',
    'ftp://example.com',
    'about:blank',
    'data:text/html,x',
    // eslint-disable-next-line no-script-url -- The kind of link that must be refused.
    'javascript:void(0)',
    ' JavaScript:void(0)',
    'java\nscript:void(0)',
  ])('rejects %j', (value) => expect(isHttpUrl(value)).toBe(false));
});
