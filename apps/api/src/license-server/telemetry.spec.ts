import { SERVER_SETTINGS_DEFAULTS, type ServerSettings, useServerSettings } from '../settings/server-settings';
import { ConfigService } from '@nestjs/config';
import { telemetryReportSchema } from '@attraccess/license-server-protocol';
import { PluginService } from '../plugin-system/plugin.service';
import { LicenseServerStateService } from './license-server-state.service';
import { LicenseServerHttpError } from './license-server-errors';
import { TelemetryReportService, installMethod, reportDay, utcDay } from './telemetry-report.service';
import { TelemetryReporter } from './telemetry-reporter.service';
import type { TelemetryFacts } from './telemetry-store.port';

const facts: TelemetryFacts = {
  users: 12,
  resources: 7,
  readers: 3,
  groups: 2,
  usageSessions: 40,
  usageMinutes: 900,
  cardSignIns: 9,
  activeUsers: 5,
};

function reports(
  license: object = {
    valid: true,
    modules: ['attractap'],
    usageLimits: { users: 50, resources: -1 },
    isNonProfit: false,
  },
) {
  const readFacts = jest.fn(async () => facts);
  jest.spyOn(PluginService, 'getPlugins').mockReturnValue([{ name: 'wago', version: '1.2.3' }] as never);
  const service = new TelemetryReportService(
    { readFacts },
    { getLicenseData: async () => license } as never,
    { getDefaultLanguage: async () => 'de' } as never,
  );
  return { service, readFacts };
}

describe('TelemetryReportService', () => {
  afterEach(() => jest.restoreAllMocks());

  it('builds a valid report from counts and totals of the previous UTC day', async () => {
    const { service, readFacts } = reports();
    const report = await service.build(new Date('2026-03-10T23:59:59.000Z'));

    expect(telemetryReportSchema.safeParse(report).success).toBe(true);
    expect(readFacts).toHaveBeenCalledWith(new Date('2026-03-09T00:00:00.000Z'), new Date('2026-03-10T00:00:00.000Z'));
    expect(report).toMatchObject({
      day: '2026-03-09',
      install: { language: 'de' },
      size: { users: 12, resources: 7, readers: 3, groups: 2, plugins: [{ name: 'wago', version: '1.2.3' }] },
      activity: { usageSessions: 40, usageMinutes: 900, cardSignIns: 9, activeUsers: 5 },
      license: {
        state: 'commercial',
        modules: ['attractap'],
        usage: { users: { count: 12, limit: 50 }, resources: { count: 7, limit: null } },
      },
    });
  });

  it('contains no email, name, id or free text anywhere in a built report', async () => {
    const text = JSON.stringify(await reports().service.build());
    expect(text).not.toMatch(/@|"email"|"userId"|"username"|"firstName"|"lastName"/i);
  });

  it('reports the license state: non-profit, commercial, or none', async () => {
    const state = async (license: object) => (await reports(license).service.build()).license.state;
    expect(await state({ valid: true, modules: [], usageLimits: {}, isNonProfit: true })).toBe('non-profit');
    expect(await state({ valid: false, modules: [], usageLimits: {}, isNonProfit: false })).toBe('none');
  });

  it('detects the install method', () => {
    expect(installMethod({ BALENA_DEVICE_UUID: 'x' }, true)).toBe('balena');
    expect(installMethod({}, true)).toBe('docker');
    expect(installMethod({}, false)).toBe('other');
    expect(utcDay(new Date('2026-03-10T23:59:59.000Z'))).toBe('2026-03-10');
    expect(reportDay(new Date('2026-03-10T00:00:00.000Z'))).toBe('2026-03-09');
    expect(reportDay(new Date('2026-03-01T23:59:59.999Z'))).toBe('2026-02-28');
  });
});

describe('TelemetryReporter', () => {
  const credentials = { instanceId: 'inst', instanceSecret: 'secret-secret-secret' };
  let values: Map<string, string>;
  let client: { telemetry: jest.Mock };
  let build: jest.Mock;

  const state = () =>
    new LicenseServerStateService({
      getPlainSetting: async (p: string, k: string) => values.get(`${p}.${k}`) ?? null,
      setPlainSetting: async (p: string, k: string, v: string | null) =>
        void (v === null ? values.delete(`${p}.${k}`) : values.set(`${p}.${k}`, v)),
      getSecretSetting: async () => ({ value: null, configured: false }),
      setSecretSetting: async () => undefined,
      forget: () => undefined,
    } as never);
  const reporter = (settings: Partial<ServerSettings> = {}) => {
    useServerSettings({
      ...SERVER_SETTINGS_DEFAULTS,
      licenseServerEnabled: true,
      telemetryEnabled: true,
      ...settings,
    });
    return new TelemetryReporter(
      new ConfigService({
        app: { LICENSE_SERVER_URL: 'https://ls.test' },
      }),
      client as never,
      { build } as never,
      state(),
    );
  };

  beforeEach(() => {
    values = new Map();
    client = { telemetry: jest.fn(async () => ({ status: 'received' })) };
    build = jest.fn(async () => ({ day: 'x' }));
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => jest.restoreAllMocks());

  it('sends at most one report per UTC day', async () => {
    const sender = reporter();
    await sender.reportIfDue(credentials, new Date('2026-03-10T01:00:00Z'));
    await sender.reportIfDue(credentials, new Date('2026-03-10T22:00:00Z'));
    expect(client.telemetry).toHaveBeenCalledTimes(1);
    await sender.reportIfDue(credentials, new Date('2026-03-11T00:00:01Z'));
    expect(client.telemetry).toHaveBeenCalledTimes(2);
  });

  it('treats "already received" as success', async () => {
    client.telemetry.mockResolvedValue({ status: 'already-received' });
    const sender = reporter();
    await sender.reportIfDue(credentials, new Date('2026-03-10T01:00:00Z'));
    await sender.reportIfDue(credentials, new Date('2026-03-10T05:00:00Z'));
    expect(client.telemetry).toHaveBeenCalledTimes(1);
  });

  it('sends nothing when telemetry or the license server is off, without even building a report', async () => {
    await reporter({ telemetryEnabled: false }).reportIfDue(credentials);
    await reporter({ licenseServerEnabled: false }).reportIfDue(credentials);
    expect(client.telemetry).not.toHaveBeenCalled();
    expect(build).not.toHaveBeenCalled();
  });

  it('retries after a failure at the next call, and passes a 401 on', async () => {
    client.telemetry.mockRejectedValueOnce(new Error('HTTP 500'));
    const sender = reporter();
    await sender.reportIfDue(credentials, new Date('2026-03-10T01:00:00Z'));
    await sender.reportIfDue(credentials, new Date('2026-03-10T02:00:00Z'));
    expect(client.telemetry).toHaveBeenCalledTimes(2);

    client.telemetry.mockRejectedValueOnce(new LicenseServerHttpError(401, 'HTTP 401'));
    await expect(sender.reportIfDue(credentials, new Date('2026-03-11T02:00:00Z'))).rejects.toMatchObject({
      status: 401,
    });
    // Only the license server's own 401 means "register again"; anything else with a status is retried later.
    client.telemetry.mockRejectedValueOnce(Object.assign(new Error('HTTP 401'), { status: 401 }));
    await expect(sender.reportIfDue(credentials, new Date('2026-03-11T03:00:00Z'))).resolves.toBeUndefined();
  });

  it('remembers the day the accepted report is about', async () => {
    await reporter().reportIfDue(credentials, new Date('2026-03-10T01:00:00Z'));
    expect(JSON.parse(values.get('app.license_server_state') ?? '{}')).toMatchObject({
      lastTelemetryDay: '2026-03-09',
    });
  });
});
