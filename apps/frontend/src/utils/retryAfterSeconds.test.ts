import { describe, expect, it } from 'vitest';
import { formatRetryWait, getRetryAfterSeconds } from './retryAfterSeconds';
import API_ERROR_TRANSLATIONS_DE from '../global-translations/api-errors.de.json';
import API_ERROR_TRANSLATIONS_EN from '../global-translations/api-errors.en.json';

describe('getRetryAfterSeconds', () => {
  it.each([
    [{ body: { message: 'TooManyAuthAttempts', retryAfterSeconds: 42 } }, 42],
    [{ body: { message: 'TooManyAuthAttempts', retryAfterSeconds: '17' } }, 17],
    [{ body: { message: 'x', retryAfterSeconds: 0 } }, ''],
    [{ body: { message: 'x', retryAfterSeconds: 'soon' } }, ''],
    [{ body: { message: 'x' } }, ''],
    [new Error('no body'), ''],
  ])('reads the wait from %j', (error, expected) => {
    expect(getRetryAfterSeconds(error as unknown as Error)).toBe(expected);
  });

  it('is shown in the shared rate-limit copy without naming sign-in', () => {
    for (const translations of [API_ERROR_TRANSLATIONS_EN, API_ERROR_TRANSLATIONS_DE]) {
      expect(translations.TooManyAuthAttempts.description).toContain('{{wait}}');
      expect(translations.AccountLocked.description).toContain('{{wait}}');
    }
    expect(JSON.stringify(API_ERROR_TRANSLATIONS_EN.TooManyAuthAttempts)).not.toMatch(/sign[- ]in/i);
  });
});

describe('formatRetryWait', () => {
  it.each([
    [1, '1 second', '1 Sekunde'],
    [59, '59 seconds', '59 Sekunden'],
    [60, '1 minute', '1 Minute'],
    [61, '2 minutes', '2 Minuten'],
    [847, '15 minutes', '15 Minuten'],
    ['', 'a moment', 'einen Moment'],
    [undefined, 'a moment', 'einen Moment'],
  ])('words %j seconds', (seconds, english, german) => {
    expect(formatRetryWait(seconds, 'en')).toBe(english);
    expect(formatRetryWait(seconds, 'de')).toBe(german);
  });
});
