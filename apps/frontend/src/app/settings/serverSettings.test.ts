import { describe, expect, it } from 'vitest';
import type { ServerSettingsDto } from '@attraccess/react-query-client';
import { BYTES_PER_MB, changedServerSettings, fromShownUnit, isWithinLimits, toShownUnit } from './serverSettings';

const saved: ServerSettingsDto = {
  frontendUrl: null,
  trustedOrigins: ['https://a.example'],
  trustProxy: '',
  sessionCookieMaxAgeMs: 604_800_000,
  maxFileSizeBytes: 5_000_000,
  imageCacheMaxAgeDays: 7,
  mcpOauthClients: '',
  licenseServerEnabled: null,
  telemetryEnabled: null,
};

describe('serverSettings', () => {
  it('keeps only the values that differ from the saved ones', () => {
    expect(changedServerSettings(saved, { trustedOrigins: ['https://a.example'], imageCacheMaxAgeDays: 0 })).toEqual({
      imageCacheMaxAgeDays: 0,
    });
    expect(changedServerSettings(undefined, { imageCacheMaxAgeDays: 0 })).toEqual({});
  });

  it('gives the saved amount back for the rounded number shown for it', () => {
    expect(toShownUnit(5_000_000, BYTES_PER_MB)).toBe(4.768);
    expect(fromShownUnit(4.768, BYTES_PER_MB, 5_000_000)).toBe(5_000_000);
    expect(fromShownUnit(20, BYTES_PER_MB, 5_000_000)).toBe(20 * BYTES_PER_MB);
  });

  it.each([
    ['maxFileSizeBytes', 1024, true],
    ['maxFileSizeBytes', 1023, false],
    ['maxFileSizeBytes', 100 * BYTES_PER_MB + 1, false],
    ['imageCacheMaxAgeDays', 0, true],
    ['imageCacheMaxAgeDays', 366, false],
    ['sessionCookieMaxAgeMs', 299_999, false],
    ['sessionCookieMaxAgeMs', 400 * 86_400_000, true],
    ['sessionCookieMaxAgeMs', Number.NaN, false],
  ] as const)('checks %s = %s against the limits of the API', (key, value, accepted) => {
    expect(isWithinLimits(key, value)).toBe(accepted);
  });
});
