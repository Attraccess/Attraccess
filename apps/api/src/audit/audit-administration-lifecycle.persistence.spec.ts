import { AuditLog } from '@attraccess/database-entities';
import { EmailTemplateType } from '@attraccess/application-models';
import { AuthenticatedRequest } from '@attraccess/plugins-backend-sdk';
import { EmailLayoutController } from '../email-layout/email-layout.controller';
import { EmailLayoutService } from '../email-layout/email-layout.service';
import { EmailTemplateController } from '../email-template/email-template.controller';
import { EmailTemplateService } from '../email-template/email-template.service';
import { MqttServerController } from '../mqtt/servers/mqtt-server.controller';
import { FixedIdMqttServerStore } from './fixed-id-mqtt-store.test-fixture';
import { MqttServerService } from '../mqtt/servers/mqtt-server.service';
import { PluginAdministrationService } from '../plugin-system/plugin-administration.service';
import { InstalledNpmPlugin, NpmPluginAuditState } from '../plugin-system/npm-plugin.service';
import { PluginController } from '../plugin-system/plugin.controller';
import { PluginService } from '../plugin-system/plugin.service';
import { clearPluginRestartRequired, markPluginRestartRequired } from '../plugin-system/runtime/restart-required';
import { setupAuditDatabase } from '../database/adapters/audit/audit.test-fixture';
import { SettingsController } from '../settings/settings.controller';
import { SERVER_SETTINGS_DEFAULTS } from '../settings/server-settings';
import { SettingsAdministrationService } from '../settings/settings-administration.service';
import { projectAuditRow } from './recorder/audit-row';
import { MqttServerUpdateChecks } from '../mqtt/mqtt-server-update-checks';

// The instance's time zone is a process setting; the spec chooses it, so the audited zone does not follow the host.
jest.mock('../common/server-time-zone', () => ({ serverTimeZone: () => 'Europe/Berlin' }));
const req = { user: { id: 42, authenticationMethod: 'api-token', apiTokenId: 9 } } as AuthenticatedRequest;
const secret = 'SECRET_MUST_NOT_BE_RECORDED';
const plugin = {
  name: '@attraccess/example',
  version: '2.0.0',
  requestedSpec: '^2.0.0',
  registryId: 'default',
  registryUrl: `https://user:${secret}@registry.example/private?token=${secret}`,
  integrity: 'sha512-YWJj',
  permissions: ['resources.read'],
  state: 'active',
  installPath: '/private/plugins/example',
  classification: 'community',
} as InstalledNpmPlugin;
function recorder() {
  return { record: jest.fn().mockResolvedValue({ status: 'recorded' }) };
}

/** The admin changes now run through the owning services, which record them; the controllers only name the actor. */
const pluginController = (
  pluginService: Record<string, unknown>,
  npm: Record<string, unknown>,
  audit: ReturnType<typeof recorder>,
) =>
  new PluginController(
    npm as never,
    new PluginAdministrationService(
      pluginService as never,
      pluginService as never,
      npm as never,
      {} as never,
      audit as never,
    ),
  );

function recorded(audit: ReturnType<typeof recorder>) {
  const events = audit.record.mock.calls.map(([event]) => event);
  for (const event of events) expect(projectAuditRow(event)).toMatchObject({ domain: 'administration' });
  expect(JSON.stringify(events)).not.toContain(secret);
  return events;
}

describe('administration lifecycle hooks', () => {
  it('awaits MQTT recording, covers create/update/delete, and excludes credentials and certificates', async () => {
    const mqttServerFields = {
      name: 'Workshop',
      host: 'mqtt.example',
      port: 8883,
      username: secret,
      caCert: secret,
      useTls: true,
      defaultPublishQos: 1,
      defaultPublishRetain: false,
      defaultSubscribeQos: 1,
    };
    const repository = new FixedIdMqttServerStore();
    const audit = recorder();
    const service = new MqttServerService(
      repository,
      { encrypt: (value: string) => `enc:${value}`, decryptIfEncrypted: (value: string) => value } as never,
      { mqttServersTotal: { inc: jest.fn(), dec: jest.fn() } } as never,
      { emit: jest.fn() } as never,
      audit as never,
      new MqttServerUpdateChecks(),
    );
    let finish: () => void;
    audit.record.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
    const controller = new MqttServerController(service, {} as never, {} as never);
    let returned = false;
    const pending = controller.createOne({ ...mqttServerFields, password: secret } as never, req).then(() => {
      returned = true;
    });
    await new Promise(setImmediate);
    expect(returned).toBe(false);
    finish();
    await pending;
    await controller.updateOne(7, { password: secret } as never, req);
    await controller.deleteOne(7, req);
    expect(recorded(audit).map((event) => event.action)).toEqual([
      'mqtt_server.created',
      'mqtt_server.updated',
      'mqtt_server.deleted',
    ]);
    expect(recorded(audit)[1]).toMatchObject({
      actor: { id: 42, authenticationMethod: 'api-token', apiTokenId: 9 },
      details: { passwordChanged: 1 },
    });
    expect(recorded(audit)[2]).toMatchObject({ subject: { type: 'mqtt-server', id: 7 } });
    // The delete above removed the server; store it again for the failure-path checks.
    await repository.createServer({ ...mqttServerFields });
    audit.record.mockResolvedValueOnce({ status: 'unavailable' });
    await expect(controller.updateOne(7, {} as never, req)).resolves.toMatchObject({ id: 7 });
    jest.spyOn(repository, 'updateServer').mockRejectedValueOnce(new Error('primary failure'));
    audit.record.mockClear();
    await expect(controller.updateOne(7, {} as never, req)).rejects.toThrow('primary failure');
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('records template and layout edits, resets and translations without body content', async () => {
    const audit = recorder();
    const templates = new EmailTemplateService(
      {
        findTemplate: jest.fn(async () => ({ body: secret })),
        updateContent: jest.fn(),
        restoreDefaults: jest.fn(),
        findTranslations: jest.fn(async () => []),
        replaceTranslations: jest.fn(async (_type, _locale, _entries, inTransaction) => inTransaction?.({})),
        deleteTranslations: jest.fn(),
      } as never,
      { validateAndConvert: jest.fn() } as never,
      audit as never,
    );
    const controller = new EmailTemplateController(templates);
    const type = EmailTemplateType.RESET_PASSWORD;
    await controller.update(type, { subject: secret, body: `<mj-text>${secret}</mj-text>` } as never, req);
    await controller.resetToDefault(type, req);
    await controller.setTranslations(type, { locale: 'de', translations: { greeting: secret } }, req);
    await controller.deleteTranslations(type, 'de', req);
    const layout = new EmailLayoutController(
      new EmailLayoutService(
        {
          getPlainSetting: jest.fn(async () => '<mj-section>{{content}}</mj-section>'),
          setPlainSetting: jest.fn(),
        } as never,
        { validateAndConvert: jest.fn() } as never,
        audit as never,
      ),
    );
    await layout.update({ body: `${secret}{{content}}` }, req);
    await layout.resetToDefault(req);
    expect(recorded(audit).map((event) => event.action)).toEqual([
      'email_template.updated',
      'email_template.reset',
      'email_template.translations_set',
      'email_template.translations_deleted',
      'email_layout.updated',
      'email_layout.reset',
    ]);
  });

  it('records setting keys, safe before/after values and credential rotation without secret material', async () => {
    const before = {
      app: { url: 'https://old.example', publicInternetUrl: null, licenseKeyConfigured: true },
      smtp: {
        host: 'old.example',
        port: 25,
        secure: false,
        service: 'SMTP',
        from: 'a@example.com',
        user: secret,
        passConfigured: true,
      },
      server: SERVER_SETTINGS_DEFAULTS,
    };
    const after = {
      server: {
        ...before.server,
        frontendUrl: `https://user:${secret}@app.example/private`,
        trustedOrigins: ['https://kiosk.example:8443', 'http://[::1]:4200'],
        trustProxy: 'loopback, 10.0.0.0/8',
        maxFileSizeBytes: 2048,
        telemetryEnabled: false,
        mcpOauthClients: JSON.stringify([
          { client_id: 'desk', client_secret: secret, redirect_uris: ['https://desk.example/cb'] },
        ]),
      },
      app: { ...before.app, url: `https://user:${secret}@new.example/private?token=${secret}` },
      smtp: { ...before.smtp, port: 465, secure: true },
    };
    const service = {
      getSystemSettings: jest.fn().mockResolvedValue(before),
      updateSystemSettings: jest.fn().mockResolvedValue(after),
      generateMetricsApiKey: jest.fn().mockResolvedValue({ apiKey: secret }),
      setMetricsApiKey: jest.fn().mockResolvedValue(undefined),
      getMetricsApiKey: jest.fn().mockResolvedValue({ configured: false }),
      getMetricsToggles: jest.fn().mockResolvedValue({ http: false }),
      getMetricsSlowQueryThresholdSeconds: jest.fn().mockResolvedValue(1),
    };
    const audit = recorder();
    const controller = new SettingsController(
      service as never,
      new SettingsAdministrationService(service as never, audit as never),
    );
    await controller.updateSystemSettings({ app: { licenseKey: secret }, smtp: { pass: secret } } as never, req);
    await expect(controller.generateMetricsApiKey(req)).resolves.toMatchObject({ apiKey: secret });
    await controller.deleteMetricsApiKey(req);
    const events = recorded(audit);
    expect(events).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          details: { settingKey: 'app.url', before: 'https://old.example', after: 'https://new.example' },
        }),
        expect.objectContaining({
          details: { settingKey: 'server.frontendUrl', before: '', after: 'https://app.example' },
        }),
        expect.objectContaining({
          details: {
            settingKey: 'server.trustedOrigins',
            before: '',
            after: 'https://kiosk.example:8443,http://[::1]:4200',
          },
        }),
        expect.objectContaining({
          details: expect.objectContaining({ settingKey: 'server.trustProxy', after: 'loopback, 10.0.0.0/8' }),
        }),
        expect.objectContaining({ details: { settingKey: 'server.mcpOauthClients', before: '', after: 'desk' } }),
        expect.objectContaining({ details: { settingKey: 'server.telemetryEnabled', before: '', after: 'false' } }),
        expect.objectContaining({ details: { settingKey: 'smtp.passwordChanged', before: 'false', after: 'true' } }),
        expect.objectContaining({
          action: 'settings.api_key.generated',
          details: { settingKey: 'metrics.apiKeyConfigured', configured: 1 },
        }),
        expect.objectContaining({
          action: 'settings.api_key.deleted',
          details: { settingKey: 'metrics.apiKeyConfigured', configured: 0 },
        }),
      ]),
    );
  });

  it('records audit, metrics and rate-limit changes using the exact supported setting keys', async () => {
    const audit = recorder();
    const service = {
      getAuditSettings: jest.fn().mockResolvedValue({ enabled: true, domains: ['administration'], retention_days: 90 }),
      updateAuditSettings: jest
        .fn()
        .mockResolvedValue({ enabled: true, domains: ['administration'], retention_days: 30 }),
      getAuthRateLimitSettings: jest.fn().mockResolvedValue({ maxAttempts: 5, exponentialBackoff: false }),
      updateAuthRateLimitSettings: jest.fn().mockResolvedValue({ maxAttempts: 3, exponentialBackoff: true }),
      getMessagingRateLimitSettings: jest.fn().mockResolvedValue({ sendMaxPerWindow: 30 }),
      updateMessagingRateLimitSettings: jest.fn().mockResolvedValue({ sendMaxPerWindow: 20 }),
      getMetricsApiKey: jest.fn().mockResolvedValue({ configured: true }),
      getMetricsToggles: jest.fn().mockResolvedValueOnce({ http: true }).mockResolvedValueOnce({ http: false }),
      getMetricsSlowQueryThresholdSeconds: jest.fn().mockResolvedValue(1),
      updateMetricsToggles: jest.fn().mockResolvedValue(undefined),
      getResourceVisibilitySettings: jest.fn().mockResolvedValue({ activityVisibility: 'all' }),
      updateResourceVisibilitySettings: jest.fn().mockResolvedValue({ activityVisibility: 'introduced' }),
    };
    const controller = new SettingsController(
      service as never,
      new SettingsAdministrationService(service as never, audit as never),
    );
    await controller.updateAuditSettings({ retention_days: 30 }, req);
    await controller.updateAuthRateLimitSettings({ maxAttempts: 3, exponentialBackoff: true }, req);
    await controller.updateMessagingRateLimitSettings({ sendMaxPerWindow: 20 }, req);
    await controller.updateMetricsSettings({ toggles: { http: false } }, req);
    await controller.updateResourceVisibilitySettings({ activityVisibility: 'introduced' }, req);
    expect(recorded(audit).map((event) => event.details.settingKey)).toEqual([
      'audit.retention_days',
      'auth.rateLimit.maxAttempts',
      'auth.rateLimit.exponentialBackoff',
      'messaging.rateLimit.sendMaxPerWindow',
      'metrics.toggles.http',
      'resources.activityVisibility',
    ]);
  });

  it('records a machine list visibility change with its before and after values (ATT-843)', async () => {
    const audit = recorder();
    const service = {
      getResourceVisibilitySettings: jest
        .fn()
        .mockResolvedValue({ activityVisibility: 'all', listVisibility: 'authenticated' }),
      updateResourceVisibilitySettings: jest
        .fn()
        .mockResolvedValue({ activityVisibility: 'all', listVisibility: 'permitted-only' }),
    };
    const controller = new SettingsController(
      service as never,
      new SettingsAdministrationService(service as never, audit as never),
    );
    await controller.updateResourceVisibilitySettings({ listVisibility: 'permitted-only' }, req);
    expect(service.updateResourceVisibilitySettings).toHaveBeenCalledWith({ listVisibility: 'permitted-only' });
    expect(recorded(audit)).toEqual([
      expect.objectContaining({
        details: { settingKey: 'resources.listVisibility', before: 'authenticated', after: 'permitted-only' },
      }),
    ]);
  });

  it('records ZIP upload/deletion and retry without archive content or raw errors', async () => {
    const audit = recorder();
    const manifest = { id: 'zip-plugin', name: 'Example', version: '1.0.0', pluginDirectory: 'example' };
    const service = {
      uploadPlugin: jest.fn().mockResolvedValue(manifest),
      deletePlugin: jest.fn().mockResolvedValue(undefined),
      requestRestart: jest.fn(),
    };
    const npm = { findInstalledByPluginId: jest.fn(), listInstalled: jest.fn().mockReturnValue([]) };
    const controller = pluginController(service, npm, audit);
    const get = jest.spyOn(PluginService, 'getManifestById').mockReturnValue(manifest as never);
    const quarantined = jest.spyOn(PluginService, 'isPluginQuarantined').mockReturnValue(true);
    const clear = jest.spyOn(PluginService, 'clearPluginQuarantine').mockImplementation(() => undefined);
    try {
      await controller.uploadPlugin(
        { originalname: 'example.zip', buffer: Buffer.from(secret) } as never,
        {} as never,
        req,
      );
      await controller.deletePlugin('zip-plugin', req);
      await controller.retryPlugin('zip-plugin', req);
      expect(recorded(audit).map((event) => event.action)).toEqual([
        'plugin.zip_uploaded',
        'plugin.zip_deleted',
        'plugin.retry_requested',
      ]);
    } finally {
      get.mockRestore();
      quarantined.mockRestore();
      clear.mockRestore();
    }
  });

  it('records registry lifecycle, package configuration and removal using safe identifiers', async () => {
    const audit = recorder();
    const npm = {
      addRegistry: jest
        .fn()
        .mockResolvedValue({ id: 'private', name: 'Private', url: plugin.registryUrl, token: secret }),
      testRegistry: jest.fn().mockResolvedValue(undefined),
      removeRegistry: jest.fn().mockResolvedValue(undefined),
      listInstalled: jest.fn().mockReturnValue([plugin]),
      removeInstalled: jest.fn().mockResolvedValue(undefined),
      updateRequestedSpec: jest.fn().mockResolvedValue(plugin),
      updateOverride: jest.fn().mockResolvedValue(plugin),
      updateVersionPolicy: jest.fn().mockResolvedValue(plugin),
      checkInstalled: jest.fn().mockResolvedValue({
        ...plugin,
        updateCheck: { candidate: '2.1.0', state: 'available', error: secret },
      }),
      setUpdatePolicy: jest.fn().mockResolvedValue({
        checksEnabled: true,
        mode: 'minor',
        automaticUpdates: true,
        schedule: { weekdays: [1, 5], startMinute: 180, durationMinutes: 60 },
        prerelease: false,
      }),
    };
    const controller = pluginController({ requestRestart: jest.fn() }, npm, audit);
    await controller.addRegistry({ name: 'Private', url: plugin.registryUrl, token: secret }, req);
    await controller.testRegistry('private', req);
    await controller.removeRegistry('private', req);
    await controller.updateInstalledPackageSpec(plugin.name, plugin.requestedSpec, req);
    await controller.updateInstalledPackageOverride(plugin.name, 'inherit', req);
    await controller.updateInstalledPackagePolicy(
      plugin.name,
      { requestedSpec: plugin.requestedSpec, updateOverride: 'inherit' },
      req,
    );
    await controller.setUpdatePolicy({}, req);
    await controller.checkInstalledPackage(plugin.name, req);
    await controller.removeInstalledPackage(plugin.name, req);
    const events = recorded(audit);
    expect(events).toHaveLength(9);
    expect(events.at(-1)).toMatchObject({
      details: { oldVersion: '2.0.0', permissionRemovals: '["resources.read"]', migrationOutcome: 'not-applicable' },
    });
    expect(events[3].details).not.toHaveProperty('migrationOutcome');
    expect(events[3].details).not.toHaveProperty('restartRequested');
    expect(events.find((event) => event.action === 'plugin.update_policy_updated')?.details).toEqual({
      checksEnabled: 1,
      automaticUpdates: 1,
      updateMode: 'minor',
      maintenanceWeekdays: '1,5',
      maintenanceStartMinute: 180,
      maintenanceDurationMinutes: 60,
      maintenanceTimeZone: 'Europe/Berlin',
      prerelease: 0,
    });
  });

  it('records observed install/replacement outcomes and preserves failed-operation errors without persisting their text', async () => {
    const audit = recorder();
    const npm = {
      listInstalled: jest.fn().mockReturnValue([{ ...plugin, version: '1.0.0' }]),
      install: jest.fn(async (_name, _spec, _registry, state: NpmPluginAuditState) => {
        Object.assign(state, {
          newVersion: '2.0.0',
          registryUrl: plugin.registryUrl,
          integrityResult: 'verified',
          permissionAdditions: '["resources.read"]',
          permissionRemovals: '[]',
          migrationOutcome: 'pending-restart',
          activationOutcome: 'restart-requested',
          restartRequested: 1,
        });
        return plugin;
      }),
      replaceInstalled: jest.fn(async (_name, _version, _permissions, _major, state: NpmPluginAuditState) => {
        Object.assign(state, { newVersion: '2.0.0', activationOutcome: 'failed', rollbackOutcome: 'succeeded' });
        throw new Error(secret);
      }),
    };
    const pluginService = { requestRestart: jest.fn() };
    const controller = pluginController(pluginService, npm, audit);
    await controller.installPackage(plugin.name, '2.0.0', { registryId: 'default' }, req);
    await expect(
      controller.replaceInstalledPackage(
        plugin.name,
        '2.0.0',
        { approvedPermissionAdditions: [], approvedMajorVersion: true },
        req,
      ),
    ).rejects.toThrow(secret);
    const events = recorded(audit);
    expect(events[0]).toMatchObject({
      outcome: 'succeeded',
      details: { migrationOutcome: 'pending-restart', provenanceResult: 'not-verified' },
    });
    expect(events[1]).toMatchObject({
      outcome: 'failed',
      details: { oldVersion: '1.0.0', newVersion: '2.0.0', rollbackOutcome: 'succeeded' },
    });
    // Package changes only mark a restart as required; the administrator restarts separately.
    expect(pluginService.requestRestart).not.toHaveBeenCalled();
  });

  describe('plugin system restart', () => {
    const fixture = setupAuditDatabase();

    beforeEach(async () => {
      await fixture.store.setPlainSetting('audit', 'domains', JSON.stringify(['administration']));
    });

    afterEach(() => clearPluginRestartRequired());

    it('persists the restart request with its pending changes before restarting', async () => {
      const pluginService = { requestRestart: jest.fn() };
      const controller = new PluginController(
        {} as never,
        new PluginAdministrationService(pluginService as never, {} as never, {} as never, {} as never, fixture.service),
      );
      markPluginRestartRequired();

      await expect(controller.restartPluginSystem(req)).resolves.toEqual({ ok: true });

      expect(pluginService.requestRestart).toHaveBeenCalledTimes(1);
      expect(await fixture.source.getRepository(AuditLog).find()).toEqual([
        expect.objectContaining({
          domain: 'administration',
          action: 'plugin.restart_requested',
          actorId: 42,
          authenticationMethod: 'api-token',
          apiTokenId: 9,
          outcome: 'succeeded',
          subjectType: 'plugin-system',
          details: { pendingChanges: 1, restartRequested: 1 },
        }),
      ]);
    });
  });
});
