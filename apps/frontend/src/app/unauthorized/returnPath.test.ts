import { describe, expect, it } from 'vitest';
import { toReturnPath } from './returnPath';

describe('toReturnPath', () => {
  it('keeps an address inside the app', () => {
    expect(toReturnPath('/resources/5?x=1#log')).toBe('/resources/5?x=1#log');
    expect(toReturnPath('/registered/%E0%A4%A')).toBe('/registered/%E0%A4%A');
  });

  it.each([
    'https://evil.example',
    '//evil.example',
    '/\\evil.example',
    '/\t/evil.example',
    'javascript:alert(1)',
    'resources',
    '',
    undefined,
    5,
    '//',
    '///',
    '/\\',
    '/register',
    '/Register',
    '/%72egister',
    '/FORGOT-PASSWORD/',
    '/forgot-password/?a=1',
  ])('falls back to / for %j', (value) => {
    expect(toReturnPath(value)).toBe('/');
  });
});
