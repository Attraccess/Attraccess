import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

import { auditSubjectKeyId, projectAdministrationAuditEvent } from '../audit/policies/administration';
import type { AuditEvent, AuditRecorder } from '../audit/recorder/audit-event';
import type { AuditQueryService } from '../audit/audit-query.service';
import type { SettingsStoreService } from '../settings/settings-store.service';
import { PluginStartupFailureAuditService } from './plugin-startup-failure-audit.service';
import { PluginService } from './plugin.service';
import { PluginBootGuard } from './runtime/boot-guard';

describe('PluginStartupFailureAuditService', () => {
  let root: string;
  let record: jest.Mock;
  let existing: unknown[];
  let auditSettings: Record<string, string>;
  let readSetting: jest.Mock;

  const service = () =>
    new PluginStartupFailureAuditService(
      { getPlainSetting: readSetting } as unknown as SettingsStoreService,
      { record } as unknown as AuditRecorder,
      { list: jest.fn(async () => ({ items: existing })) } as unknown as AuditQueryService,
    );

  /** The completed boot after the one that quarantined the plugin: the quarantine is read from disk. */
  const nextBoot = () => {
    PluginService.configure({ PLUGIN_DIR: root, RESTART_BY_EXIT: true });
    return service().onApplicationBootstrap();
  };

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'plugin-startup-audit-'));
    mkdirSync(join(root, 'broken'));
    writeFileSync(
      join(root, 'broken', 'plugin.json'),
      JSON.stringify({
        name: 'broken-plugin',
        version: '1.2.0',
        attraccessVersion: { min: '2.0.0-0' },
        main: { backend: { directory: 'dist', entryPoint: 'index.js' } },
      }),
    );
    PluginService.configure({ PLUGIN_DIR: root, RESTART_BY_EXIT: true });
    PluginBootGuard.quarantinePluginDirectory(
      root,
      'broken',
      new Error('connect mqtt://user:secret@broker failed'),
      'module-init',
    );
    record = jest.fn(async () => ({ status: 'recorded' }));
    existing = [];
    auditSettings = {};
    readSetting = jest.fn(async (_scope: string, key: string) => auditSettings[key] ?? null);
  });
  afterEach(() => {
    jest.restoreAllMocks();
    rmSync(root, { recursive: true, force: true });
  });

  it('records the failure once, as the system and without the error message', async () => {
    await nextBoot();
    await nextBoot();

    expect(record).toHaveBeenCalledTimes(1);
    const event = record.mock.calls[0][0] as AuditEvent<'administration'>;
    const pluginId = PluginService.getDiscoveredPlugins()[0].id;
    expect(event).toMatchObject({
      domain: 'administration',
      action: 'plugin.startup_failed',
      actor: { id: null, authenticationMethod: null },
      subject: { type: 'plugin-package', id: auditSubjectKeyId('broken-plugin') },
      outcome: 'failed',
    });
    expect(event.details).toEqual({
      pluginId,
      pluginName: 'broken-plugin',
      pluginVersion: '1.2.0',
      failurePhase: 'module-init',
      restartRequested: 0,
    });
    expect(
      projectAdministrationAuditEvent({
        action: event.action,
        operationId: event.operationId,
        actorId: null,
        subjectType: 'plugin-package',
        subjectId: event.subject.id as number,
        outcome: 'failed',
        details: event.details as Record<string, string | number>,
      }),
    ).not.toBeNull();
    // The quarantine itself stays.
    expect(PluginService.isPluginQuarantined({ pluginDirectory: 'broken' })).toBe(true);
  });

  it.each([
    ['the recorder cannot store it', () => record.mockResolvedValueOnce({ status: 'unavailable' })],
    ['the settings cannot be read', () => readSetting.mockRejectedValueOnce(new Error('database down'))],
  ])('keeps the marker for a later start when %s', async (_reason, fail) => {
    fail();
    await nextBoot();
    expect(PluginBootGuard.pendingFailureAudits()).toHaveLength(1);

    await nextBoot();
    expect(PluginBootGuard.pendingFailureAudits()).toEqual([]);
    expect(record.mock.calls.at(-1)[0]).toMatchObject({ action: 'plugin.startup_failed' });
  });

  it('writes no second entry when only clearing the marker failed', async () => {
    existing = [{}];

    await nextBoot();

    expect(record).not.toHaveBeenCalled();
    expect(PluginBootGuard.pendingFailureAudits()).toEqual([]);
  });

  it.each([
    ['audit is off', { enabled: 'false' }],
    ['the administration domain is off', { domains: '["identity"]' }],
  ])('drops the marker without an entry when %s', async (_reason, settings) => {
    auditSettings = settings;

    await nextBoot();

    expect(record).not.toHaveBeenCalled();
    expect(PluginBootGuard.pendingFailureAudits()).toEqual([]);
  });

  it('keeps the marker while the package cannot be found', async () => {
    rmSync(join(root, 'broken'), { recursive: true });

    await nextBoot();

    expect(record).not.toHaveBeenCalled();
    expect(PluginBootGuard.pendingFailureAudits()).toHaveLength(1);
  });
});
