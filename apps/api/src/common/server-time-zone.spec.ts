import { timeZoneOrUtc } from './server-time-zone';

describe('serverTimeZone', () => {
  it('keeps a zone name', () => {
    expect(timeZoneOrUtc('Europe/Berlin')).toBe('Europe/Berlin');
    expect(timeZoneOrUtc('UTC')).toBe('UTC');
  });

  it.each([null, undefined, '', 'Nowhere/City', '+01:00', '-05:00', '+01:00x'])('is UTC for %p', (resolved) => {
    expect(timeZoneOrUtc(resolved)).toBe('UTC');
  });
});
