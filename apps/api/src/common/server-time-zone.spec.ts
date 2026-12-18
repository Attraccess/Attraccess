import { serverTimeZone } from './server-time-zone';

describe('serverTimeZone', () => {
  it('is the zone the runtime reports (TZ)', () => {
    expect(serverTimeZone('Europe/Berlin')).toBe('Europe/Berlin');
    expect(serverTimeZone('UTC')).toBe('UTC');
  });

  it.each([null, '', 'Nowhere/City', '+01:00x'])('is UTC for %p', (resolved) => {
    expect(serverTimeZone(resolved as unknown as string)).toBe('UTC');
  });

  it('reads the zone of this process when asked for nothing', () => {
    expect(serverTimeZone()).toBe(Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC');
  });
});
