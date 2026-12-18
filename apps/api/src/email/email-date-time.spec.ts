import { serverTimeZone, timeZoneOrUtc } from '../common/server-time-zone';
import { emailDateTimeFormatter } from './email-date-time';

describe('emailDateTimeFormatter', () => {
  const berlin = 'Europe/Berlin';
  const winter = new Date('2026-12-18T11:38:44.000Z');
  const summer = new Date('2026-06-18T10:38:44.000Z');

  it('formats English like "18 Dec 2026, 12:38 CET" in the zone of the server', () => {
    expect(emailDateTimeFormatter('en', undefined, berlin)(winter)).toBe('18 Dec 2026, 12:38 CET');
    expect(emailDateTimeFormatter('en', undefined, berlin)(summer)).toBe('18 Jun 2026, 12:38 CEST');
  });

  it('formats German like "18.12.2026, 12:38 MEZ"', () => {
    expect(emailDateTimeFormatter('de', undefined, berlin)(winter)).toBe('18.12.2026, 12:38 MEZ');
    expect(emailDateTimeFormatter('de', undefined, berlin)(summer)).toBe('18.06.2026, 12:38 MESZ');
  });

  it('falls back to English for a language without a format', () => {
    expect(emailDateTimeFormatter('fr', undefined, berlin)(winter)).toBe('18 Dec 2026, 12:38 CET');
  });

  it('defaults to the zone of the server, UTC when that is not a zone', () => {
    expect(emailDateTimeFormatter('en', undefined, 'UTC')(winter)).toMatch(/^18 Dec 2026, 11:38 (UTC|GMT)$/);
    expect(emailDateTimeFormatter('de', undefined, timeZoneOrUtc('Nowhere/City'))(winter)).toMatch(
      /^18\.12\.2026, 11:38 (UTC|GMT)$/,
    );
    expect(emailDateTimeFormatter('en')(winter)).toBe(
      emailDateTimeFormatter('en', undefined, serverTimeZone())(winter),
    );
  });

  describe('with a date and time formatting locale of the recipient', () => {
    it('wins over the email language, with 2-digit numeric date and time and the zone', () => {
      expect(emailDateTimeFormatter('en', 'de-DE', berlin)(winter)).toBe('18.12.2026, 12:38 MEZ');
      expect(emailDateTimeFormatter('de', 'en-GB', berlin)(winter)).toBe('18/12/2026, 12:38 CET');
      expect(emailDateTimeFormatter('de', 'en-US', berlin)(winter)).toBe('12/18/2026, 12:38 PM GMT+1');
    });

    it.each([null, undefined, '', 'not a locale', 'xx-ZZ-invalid-tag-'])(
      'falls back to the language format for %p',
      (stored) => {
        expect(emailDateTimeFormatter('de', stored, berlin)(winter)).toBe('18.12.2026, 12:38 MEZ');
      },
    );
  });

  it('formats strings too, and leaves one that is no date as it is', () => {
    expect(emailDateTimeFormatter('en', undefined, berlin)('2026-12-18T11:38:44.000Z')).toBe('18 Dec 2026, 12:38 CET');
    expect(emailDateTimeFormatter('en', undefined, berlin)('soon')).toBe('soon');
  });

  it('keeps an absent time absent', () => {
    expect(emailDateTimeFormatter('en', undefined, berlin)(null)).toBeNull();
    expect(emailDateTimeFormatter('en', undefined, berlin)(undefined)).toBeNull();
  });
});
