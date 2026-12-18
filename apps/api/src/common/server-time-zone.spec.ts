import { serverTimeZone, timeZoneOrUtc } from './server-time-zone';

describe('serverTimeZone', () => {
  it('keeps a zone name', () => {
    expect(timeZoneOrUtc('Europe/Berlin')).toBe('Europe/Berlin');
    expect(timeZoneOrUtc('UTC')).toBe('UTC');
  });

  it.each([null, undefined, '', 'Nowhere/City', '+01:00', '-05:00', '+01:00x'])('is UTC for %p', (resolved) => {
    expect(timeZoneOrUtc(resolved)).toBe('UTC');
  });

  // Jest gives tests a copy of `process.env`, so a test cannot change the zone of the runtime.
  it('reads the zone of this process', () => {
    expect(serverTimeZone()).toBe(timeZoneOrUtc(Intl.DateTimeFormat().resolvedOptions().timeZone));
  });
});
