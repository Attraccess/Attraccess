import {
  AdministrationAuditInput as AdministrationAuditEvent,
  projectAdministrationAuditEvent,
  safeAuditOrigin,
  safeRequestedSpec,
} from './policies/administration';
import { SERVER_SETTINGS_DEFAULTS } from '../settings/server-settings';
import { SettingsAdministrationService, systemSettingChanges } from '../settings/settings-administration.service';
import { projectAuditRow } from './recorder/audit-row';

const event: AdministrationAuditEvent = {
  action: 'mqtt_server.created',
  actorId: 42,
  authenticationMethod: 'api-token',
  apiTokenId: 9,
  subjectType: 'mqtt-server',
  subjectId: 7,
  details: { host: 'mqtt.example.test', port: 8883, passwordChanged: 1 },
};

describe('administration audit policy', () => {
  it('rejects malformed operation identity, unsupported outcomes and incomplete setting deltas', () => {
    for (const override of [
      { operationId: 'not-a-uuid' },
      { operationId: 5 },
      { outcome: 'pending' },
      { authenticationMethod: 'unknown' },
    ]) {
      expect(projectAdministrationAuditEvent({ ...event, ...override } as never)).toBeNull();
    }
    for (const details of [
      { settingKey: 'smtp.port', before: '25' },
      { settingKey: 'smtp.port', after: '587' },
      { before: '25', after: '587' },
    ]) {
      expect(
        projectAdministrationAuditEvent({ ...event, action: 'settings.updated', subjectType: 'setting', details }),
      ).toBeNull();
    }
    expect(
      projectAdministrationAuditEvent({
        ...event,
        operationId: '12345678-1234-1234-1234-123456789abc',
        authenticationMethod: undefined,
        apiTokenId: undefined,
        outcome: 'failed',
      }),
    ).not.toBeNull();
  });

  it('preserves API-token attribution and clones only approved own scalar values', () => {
    const result = projectAdministrationAuditEvent(event);
    expect(result).toEqual(event);
    expect(result.details).not.toBe(event.details);
    event.details.port = 1883;
    expect(result.details.port).toBe(8883);
    event.details.port = 8883;
  });

  it.each(['password', 'token', 'caCert', 'clientSecret', 'body', 'registryCredentials', 'before'])(
    'rejects %s even when other fields are safe',
    (key) => {
      expect(
        projectAdministrationAuditEvent({ ...event, details: { ...event.details, [key]: 'secret-marker' } }),
      ).toBeNull();
    },
  );

  it.each([NaN, Infinity, -1, 1.5])('rejects an invalid numeric field %s', (port) => {
    expect(projectAdministrationAuditEvent({ ...event, details: { port } })).toBeNull();
  });

  it('rejects accessors without evaluating them and rejects inherited data', () => {
    const getter = jest.fn(() => 'secret');
    expect(
      projectAdministrationAuditEvent({ ...event, details: Object.defineProperty({}, 'host', { get: getter }) }),
    ).toBeNull();
    expect(getter).not.toHaveBeenCalled();
    expect(projectAdministrationAuditEvent({ ...event, details: Object.create({ host: 'hidden' }) })).toBeNull();
  });

  it('accepts a plugin startup failure from the system, with a known phase and no error text', () => {
    const failure: AdministrationAuditEvent = {
      action: 'plugin.startup_failed',
      actorId: null,
      subjectType: 'plugin-package',
      subjectId: 7,
      outcome: 'failed',
      details: {
        pluginId: 'abc123',
        pluginName: '@attraccess/plugin-wago',
        pluginVersion: '1.2.0',
        failurePhase: 'application-bootstrap',
        restartRequested: 1,
      },
    };
    expect(projectAdministrationAuditEvent(failure)).toEqual(failure);
    for (const failurePhase of ['import', 'migration', 'module-init'])
      expect(
        projectAdministrationAuditEvent({ ...failure, details: { ...failure.details, failurePhase } }),
      ).not.toBeNull();
    for (const details of [{ failurePhase: 'runtime' }, { error: 'connect mqtt://user:secret@broker failed' }])
      expect(projectAdministrationAuditEvent({ ...failure, details: { ...failure.details, ...details } })).toBeNull();
  });

  it('accepts a restored device from the system, but no change of its setting', () => {
    const restored: AdministrationAuditEvent = {
      action: 'device.state_restored',
      actorId: null,
      subjectType: 'device',
      subjectId: 7,
      outcome: 'succeeded',
      details: {
        provider: 'matter',
        deviceId: '1',
        deviceName: 'Relay',
        partKey: 'main',
        actionName: 'Off',
        actionOutcome: 'confirmed',
      },
    };
    expect(projectAdministrationAuditEvent(restored)).toEqual(restored);
    const changed = {
      ...restored,
      action: 'device.interruption_updated' as const,
      details: { afterInterruption: 'off', previousAfterInterruption: 'restore' },
    };
    expect(projectAdministrationAuditEvent(changed)).toBeNull();
    expect(projectAdministrationAuditEvent({ ...changed, actorId: 1 })).not.toBeNull();
  });

  it('rejects incorrect targets and incomplete or inconsistent principals', () => {
    for (const invalid of [
      { actorId: 0 },
      { subjectId: 0 },
      { subjectType: 'setting' },
      { apiTokenId: undefined },
      { authenticationMethod: 'session' },
      { action: 'plugin.unknown' },
    ])
      expect(projectAdministrationAuditEvent({ ...event, ...invalid } as AdministrationAuditEvent)).toBeNull();
  });

  it('accepts safe setting snapshots but rejects arbitrary objects and credential values', () => {
    const setting = { ...event, action: 'settings.updated', subjectType: 'setting' };
    expect(
      projectAdministrationAuditEvent({
        ...setting,
        details: { settingKey: 'smtp.passConfigured', before: 'false', after: 'true' },
      }),
    ).not.toBeNull();
    for (const details of [
      { settingKey: 'smtp.pass', before: '', after: 'secret-marker' },
      { settingKey: 'smtp.passConfigured', before: 'false', after: 'secret-marker' },
      { settingKey: 'app.url', before: '', after: 'https://user:secret@example.com/path?token=secret-marker' },
      { settingKey: 'smtp.port', before: '25', after: '{"password":"secret-marker"}' },
    ])
      expect(projectAdministrationAuditEvent({ ...setting, details })).toBeNull();
  });

  it.each([
    ['networkRestriction.allowedRanges', '10.0.0.0/8,fc00::/7,127.0.0.0/8', '10.0.0.0/8,203.0.113.5,2001:db8::/32…'],
    ['networkRestriction.allowedRanges', 'removed: 10.0.0.0/8', 'added: 0.0.0.0/0,::/0'],
    ['networkRestriction.enabled', 'false', 'true'],
    ['networkRestriction.ipSource', 'client', 'header'],
    ['networkRestriction.headerName', 'X-Real-Ip', 'X-Client-Ip'],
    ['networkRestriction.roleActions', 'user: ', 'user: door.open,usage.start'],
    ['attractap.allowUidOnlyCards', 'false', 'true'],
    ['attractap.allowUidOnlyCards', 'true', 'false'],
  ])('accepts %s changes', (settingKey, before, after) => {
    expect(
      projectAdministrationAuditEvent({
        ...event,
        action: 'settings.updated',
        subjectType: 'setting',
        details: { settingKey, before, after },
      }),
    ).not.toBeNull();
  });

  it.each([
    ['networkRestriction.allowedRanges', 'https://user:secret@example.com'],
    ['networkRestriction.ipSource', 'secret-marker'],
    ['networkRestriction.headerName', 'X Real\nInjected'],
    ['networkRestriction.roleActions', 'user: {"password":"secret-marker"}'],
    ['attractap.allowUidOnlyCards', 'yes'],
  ])('rejects free text in %s changes', (settingKey, after) => {
    expect(
      projectAdministrationAuditEvent({
        ...event,
        action: 'settings.updated',
        subjectType: 'setting',
        details: { settingKey, before: '', after },
      }),
    ).toBeNull();
  });

  it.each(['all', 'selected', 'secured'])('accepts the card writer mode %s', (after) => {
    expect(
      projectAdministrationAuditEvent({
        ...event,
        action: 'settings.updated',
        subjectType: 'setting',
        details: { settingKey: 'attractap.cardWriterMode', before: 'all', after },
      }),
    ).not.toBeNull();
  });

  it('rejects an unknown card writer mode', () => {
    expect(
      projectAdministrationAuditEvent({
        ...event,
        action: 'settings.updated',
        subjectType: 'setting',
        details: { settingKey: 'attractap.cardWriterMode', before: 'all', after: 'secret-marker' },
      }),
    ).toBeNull();
  });

  it.each(['en', 'de'])('accepts canonical %s language changes', (after) => {
    expect(
      projectAdministrationAuditEvent({
        ...event,
        action: 'settings.updated',
        subjectType: 'setting',
        details: { settingKey: 'app.defaultLanguage', before: 'de', after },
      }),
    ).not.toBeNull();
  });

  it.each(['', 'fr', 'de-DE', 'secret-marker'])('rejects noncanonical language audit values %s', (after) => {
    expect(
      projectAdministrationAuditEvent({
        ...event,
        action: 'settings.updated',
        subjectType: 'setting',
        details: { settingKey: 'app.defaultLanguage', before: 'de', after },
      }),
    ).toBeNull();
  });

  it('removes credentials, query data and private paths from registry URLs and custom package specs', () => {
    expect(safeAuditOrigin('https://user:secret@example.com/private?token=secret#fragment')).toBe(
      'https://example.com',
    );
    for (const spec of [
      'git+ssh://user:secret@example.com/private',
      'file:/private/secret',
      'https://host/x?token=secret',
    ])
      expect(safeRequestedSpec(spec)).toBe('custom-source');
    for (const spec of ['latest', '^1.2.3', '1.2.3-beta.1', '>=1 <2']) expect(safeRequestedSpec(spec)).toBe(spec);
  });

  it('accepts core and plugin email template keys, and nothing else', () => {
    const templateEvent = (templateType: string) =>
      projectAdministrationAuditEvent({
        ...event,
        action: 'email_template.updated',
        subjectType: 'email-template',
        details: { templateType },
      });
    for (const accepted of ['verify-email', 'plugin.reservations.confirmed', 'plugin.@acme/booking.reminder_24h'])
      expect(templateEvent(accepted)?.details).toEqual({ templateType: accepted });
    for (const rejected of [
      'unknown',
      'plugin.reservations',
      'plugin.reservations.Bad',
      'plugin.a b.c',
      'x'.repeat(300),
    ])
      expect(templateEvent(rejected)).toBeNull();
  });

  it('accepts the system actor only for what the host does on its own', () => {
    const system = { actorId: null, subjectType: 'plugin-package', subjectId: 7, details: { packageName: 'p' } };
    for (const action of ['plugin.replaced', 'plugin.activation_completed'])
      expect(projectAdministrationAuditEvent({ ...system, action })).toMatchObject({ actorId: null });
    for (const action of ['plugin.installed', 'plugin.removed', 'plugin.update_override_updated'])
      expect(projectAdministrationAuditEvent({ ...system, action })).toBeNull();
    for (const credential of [{ authenticationMethod: 'session' as const }, { apiTokenId: 9 }])
      expect(projectAdministrationAuditEvent({ ...system, action: 'plugin.replaced', ...credential })).toBeNull();
  });

  it('records the license keys the license server added or removed without a user, never a key', () => {
    const managed = {
      actorId: null,
      subjectType: 'setting',
      subjectId: 7,
      details: {
        settingKey: 'app.managedLicenseKeys',
        licenseId: 'f2513c37-5cc0-4d9a-8e79-247e6ec82fdc',
        licenseKeyId: 'e8983e92f74f',
        licenseKeyKind: 'commercial',
        origin: 'license-server',
      },
    };
    for (const action of ['settings.managed_license_key.added', 'settings.managed_license_key.removed']) {
      expect(projectAdministrationAuditEvent({ ...managed, action })).toMatchObject({ actorId: null, action });
      expect(
        projectAdministrationAuditEvent({ ...managed, action, details: { ...managed.details, key: 'abc.def' } }),
      ).toBeNull();
    }
    expect(projectAdministrationAuditEvent({ ...managed, action: 'settings.license_key.added' })).toBeNull();
    expect(
      projectAdministrationAuditEvent({
        ...managed,
        action: 'settings.managed_license_key.added',
        details: { ...managed.details, settingKey: 'app.licenseKeys' },
      }),
    ).toBeNull();
  });

  it('keeps the counts and the source of a plugin data delete, and nothing else', () => {
    const deleted = {
      actorId: 42,
      action: 'plugin.data_deleted',
      subjectType: 'plugin-package',
      subjectId: 7,
      details: {
        pluginId: 'WILE7_rolkeNfuvPHfPs0',
        pluginName: 'matter',
        tables: 7,
        readers: 2,
        bleEndpoints: 0,
        protected: 1,
        source: 'removed-plugin',
      },
    };
    expect(projectAdministrationAuditEvent(deleted)).toMatchObject({ details: deleted.details });
    expect(projectAdministrationAuditEvent({ ...deleted, details: { ...deleted.details, source: 'cron' } })).toBeNull();
    expect(
      projectAdministrationAuditEvent({ ...deleted, details: { ...deleted.details, tableNames: 'plugin_matter_x' } }),
    ).toBeNull();
  });

  it('keeps the record of long lists of origins and proxies as what was added and removed', () => {
    const origins = Array.from({ length: 30 }, (_, i) => `https://kiosk_${i}.example`);
    const server = { ...SERVER_SETTINGS_DEFAULTS, trustedOrigins: origins, trustProxy: '10.0.0.0/8' };
    const settings = (change: object) => ({ app: {}, smtp: {}, server: { ...server, ...change } }) as never;
    const audited = (change: object) =>
      systemSettingChanges(settings({}), settings(change)).map(([settingKey, before, after]) => {
        const details = { settingKey, before, after };
        const kept = { ...event, action: 'settings.updated', subjectType: 'setting', details };
        expect(projectAdministrationAuditEvent(kept as never)?.details).toEqual(details);
        return details;
      });

    expect(audited({})).toEqual([]);
    expect(audited({ trustedOrigins: [...origins.slice(1), 'https://new.example'] })).toEqual([
      {
        settingKey: 'server.trustedOrigins',
        before: 'removed: https://kiosk_0.example',
        after: 'added: https://new.example',
      },
    ]);
    // The path is not recorded, that it changed is.
    const address = { settingKey: 'server.frontendUrl', before: '', after: 'https://app.example' };
    expect(audited({ frontendUrl: 'https://app.example/x' })).toEqual([address]);
    const paths = ['x', 'y'].map((path) => settings({ frontendUrl: `https://app.example/${path}` }));
    expect(systemSettingChanges(paths[0], paths[1])).toEqual([
      ['server.frontendUrl', 'https://app.example', 'https://app.example'],
    ]);
    const proxies = Array.from({ length: 40 }, (_, i) => `192.168.${i}.0/24`).join(', ');
    const [{ before, after }] = audited({ trustProxy: proxies });
    expect(before).toBe('removed: 10.0.0.0/8');
    expect(after).toMatch(/^added: 192\.168\.0\.0\/24, .*…$/);
  });

  describe('switching the recording of plugin domains', () => {
    const actor = { id: 42, authenticationMethod: 'session' as const };
    const audited = async (before: string[], after: string[]) => {
      const record = jest.fn().mockResolvedValue({ status: 'recorded' });
      const settings = (plugin_domains_disabled: string[]) => ({
        enabled: true,
        domains: ['administration'],
        retention_days: 90,
        plugin_domains_disabled,
      });
      await new SettingsAdministrationService(
        {
          getAuditSettings: async () => settings(before),
          updateAuditSettings: async () => settings(after),
        } as never,
        { record } as never,
      ).updateAuditSettings({}, actor);
      return record.mock.calls.map(([change]) => {
        const row = projectAuditRow(change);
        expect(row).toMatchObject({ domain: 'administration', action: 'settings.updated' });
        return change.details;
      });
    };
    const settingKey = 'audit.plugin_domains_disabled';
    const longList = Array.from(
      { length: 64 },
      (_, i) => `plugin_${String.fromCharCode(97 + Math.floor(i / 26), 97 + (i % 26))}${'_x'.repeat(11)}`,
    );

    it('is recorded for one domain, off and on again', async () => {
      expect(await audited([], ['wago'])).toEqual([{ settingKey, before: '', after: 'wago' }]);
      expect(await audited(['wago', 'smart_locks'], ['smart_locks'])).toEqual([
        { settingKey, before: 'wago,smart_locks', after: 'smart_locks' },
      ]);
    });

    it('is recorded for a long list as what was removed and added', async () => {
      expect(await audited(longList.slice(0, 63), longList)).toEqual([
        { settingKey, before: 'removed: ', after: `added: ${longList[63]}` },
      ]);
      expect(await audited(longList, longList.slice(1))).toEqual([
        { settingKey, before: `removed: ${longList[0]}`, after: 'added: ' },
      ]);
      const [all] = await audited([], longList);
      expect(all.before).toBe('removed: ');
      expect(all.after).toMatch(/^added: plugin_aa.*…$/);
    });

    it('refuses values that are not domain names', () => {
      for (const after of ['Wago', 'wago, other', 'wago;', 'added: Wago', `a${'b'.repeat(32)}`]) {
        const details = { settingKey, before: '', after };
        expect(
          projectAdministrationAuditEvent({ ...event, action: 'settings.updated', subjectType: 'setting', details }),
        ).toBeNull();
      }
    });
  });
});
