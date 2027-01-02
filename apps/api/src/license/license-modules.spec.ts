import { GUARDS_METADATA } from '@nestjs/common/constants';
import { ArgumentMetadata, BadRequestException, NotFoundException, ValidationPipe } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ExecutionContextHost } from '@nestjs/core/helpers/execution-context-host';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { LicenseRefusalCode } from '@attraccess/application-models';
import { AuthenticatedRequest, DualAuthGuard, EffectivePermissionsGuard } from '@attraccess/plugins-backend-sdk';
import { projectAdministrationAuditEvent } from '../audit/policies/administration';
import { AUDIT_RECORDER } from '../audit/recorder/audit-event';
import type { LoadedPluginManifest } from '../plugin-system/plugin.manifest';
import { PluginService } from '../plugin-system/plugin.service';
import { LICENSE_KEY_CHANGED_EVENT } from '../settings/constants';
import { SettingsService } from '../settings/settings.service';
import { UpdateLicenseModuleDto } from './dtos/license-module.dto';
import { LicenseModulesController } from './license-modules.controller';
import { LicenseModulesService } from './license-modules.service';
import { LicenseService, NON_PROFIT_LICENSE_KEY } from './license.service';

jest.mock('@licenso/client', () => ({ verifyLicense: jest.fn() }));

const req = { user: { id: 7 } } as AuthenticatedRequest;

describe('license module switches', () => {
  let disabled: Set<string>;
  let keys: string[];
  let controller: LicenseModulesController;
  let licenses: LicenseService;
  let events: { emit: jest.Mock };
  let audit: { record: jest.Mock };

  beforeEach(async () => {
    disabled = new Set();
    keys = [NON_PROFIT_LICENSE_KEY];
    events = { emit: jest.fn() };
    audit = { record: jest.fn().mockResolvedValue({ status: 'recorded' }) };
    const settings = {
      getLicenseKeys: jest.fn(async () => keys),
      getManagedLicenseKeyState: jest.fn(async () => null),
      getUrl: jest.fn(async () => null),
      getDisabledLicenseModules: jest.fn(async () => [...disabled]),
      setLicenseModuleEnabled: jest.fn(async (module: string, enabled: boolean) => {
        const wasEnabled = !disabled.has(module);
        if (enabled) disabled.delete(module);
        else disabled.add(module);
        return wasEnabled;
      }),
    };
    const config = { LICENSO_PUBLIC_KEY: 'public' };
    const moduleRef = await Test.createTestingModule({
      controllers: [LicenseModulesController],
      providers: [
        LicenseModulesService,
        LicenseService,
        { provide: SettingsService, useValue: settings },
        { provide: ConfigService, useValue: { get: () => config, getOrThrow: () => config } },
        { provide: EventEmitter2, useValue: events },
        { provide: AUDIT_RECORDER, useValue: audit },
      ],
    }).compile();
    controller = moduleRef.get(LicenseModulesController);
    licenses = moduleRef.get(LicenseService);
  });

  it.each(['list', 'setEnabled'] as const)('requires system.settings.manage to %s', (method) => {
    const handler = LicenseModulesController.prototype[method];
    expect(Reflect.getMetadata(GUARDS_METADATA, handler)).toEqual(
      expect.arrayContaining([DualAuthGuard, EffectivePermissionsGuard]),
    );
    const request = { user: { id: 1, effectivePermissions: new Set(['resources.read']) } };
    const check = () =>
      new EffectivePermissionsGuard(new Reflector()).canActivate(
        new ExecutionContextHost([request], LicenseModulesController, handler),
      );
    expect(check).toThrow('Insufficient permissions');
    request.user.effectivePermissions.add('system.settings.manage');
    expect(check()).toBe(true);
  });

  it('switches a module off and on, audits it and announces it once per change', async () => {
    await expect(controller.setEnabled('billing', { enabled: false }, req)).resolves.toContainEqual({
      module: 'billing',
      enabled: false,
      restartsServer: false,
    });
    await expect(licenses.getLicenseData()).resolves.toMatchObject({
      valid: true,
      disabledModules: ['billing'],
    });
    expect((await licenses.getLicenseData()).modules).not.toContain('billing');
    expect((await licenses.getGrantedLicenseData()).modules).toContain('billing');
    await expect(licenses.verifyLicense({ modules: ['billing'] })).rejects.toMatchObject({
      code: LicenseRefusalCode.ModuleDisabled,
      modules: ['billing'],
    });
    await expect(licenses.verifyLicense({ modules: ['billing', 'unknown'] })).rejects.toMatchObject({
      code: LicenseRefusalCode.ModuleMissing,
      modules: ['unknown'],
    });
    expect(events.emit).toHaveBeenCalledWith(LICENSE_KEY_CHANGED_EVENT);

    // The same value again changes nothing.
    await controller.setEnabled('billing', { enabled: false }, req);
    expect(audit.record).toHaveBeenCalledTimes(1);
    expect(events.emit).toHaveBeenCalledTimes(1);

    await controller.setEnabled('billing', { enabled: true }, req);
    await expect(licenses.verifyLicense({ modules: ['billing'] })).resolves.toBeDefined();

    const event = audit.record.mock.calls[0][0];
    expect(event.details).toEqual({
      settingKey: 'app.disabledLicenseModules',
      licenseModule: 'billing',
      before: '{"moduleSwitch":"on"}',
      after: '{"moduleSwitch":"off"}',
    });
    expect(
      projectAdministrationAuditEvent({
        action: event.action,
        actorId: 7,
        subjectType: event.subject.type,
        subjectId: event.subject.id,
        details: event.details,
      } as never),
    ).not.toBeNull();
  });

  it('refuses a switch value that is not a boolean, also under the implicit conversion of the API', async () => {
    const pipe = new ValidationPipe({ transform: true, transformOptions: { enableImplicitConversion: true } });
    const body: ArgumentMetadata = { type: 'body', metatype: UpdateLicenseModuleDto };
    for (const enabled of ['false', 'yes', 0, undefined]) {
      await expect(pipe.transform({ enabled }, body)).rejects.toBeInstanceOf(BadRequestException);
    }
    await expect(pipe.transform({ enabled: false }, body)).resolves.toMatchObject({ enabled: false });
  });

  it('stays a valid license with every module switched off', async () => {
    for (const { module } of await controller.list()) await controller.setEnabled(module, { enabled: false }, req);
    await expect(licenses.getLicenseData()).resolves.toMatchObject({ valid: true, modules: [] });
    await expect(licenses.verifyLicense()).resolves.toBeDefined();
  });

  it('refuses a module the license does not grant, and stores nothing', async () => {
    await expect(controller.setEnabled('wago', { enabled: false }, req)).rejects.toThrow(NotFoundException);
    keys = [];
    await expect(controller.setEnabled('billing', { enabled: false }, req)).rejects.toThrow(NotFoundException);
    expect(disabled.size).toBe(0);
    expect(audit.record).not.toHaveBeenCalled();
    expect(events.emit).not.toHaveBeenCalled();
  });

  it('keeps the choice while the key is gone and applies it when the module is granted again', async () => {
    await controller.setEnabled('sso', { enabled: false }, req);
    keys = [];
    await expect(controller.list()).resolves.toEqual([]);
    keys = [NON_PROFIT_LICENSE_KEY];
    await expect(controller.list()).resolves.toContainEqual({
      module: 'sso',
      enabled: false,
      restartsServer: false,
    });
  });

  describe('restartsServer', () => {
    const plugin = (name: string, modules: string[]) =>
      ({ name, pluginDirectory: name, license: { required: true, modules } }) as unknown as LoadedPluginManifest;
    const restarting = async () => (await controller.list()).filter((m) => m.restartsServer).map((m) => m.module);
    /** What the running server decided its plugins with at its start. */
    const startServer = async () => PluginService.setLicenseSnapshot(await licenses.getLicenseData());

    afterEach(() => {
      jest.restoreAllMocks();
      PluginService.configure({ PLUGIN_DIR: '/nonexistent', RESTART_BY_EXIT: true });
    });

    it('is set only for the module a plugin needs, and is the answer the restart itself follows', async () => {
      jest.spyOn(PluginService, 'getPlugins').mockReturnValue([plugin('door', ['sso'])]);
      await startServer();
      expect(await restarting()).toEqual(['sso']);

      await controller.setEnabled('billing', { enabled: false }, req);
      expect(PluginService.licenseDecisionChanges(await licenses.getLicenseData())).toBe(false);
      await controller.setEnabled('sso', { enabled: false }, req);
      expect(PluginService.licenseDecisionChanges(await licenses.getLicenseData())).toBe(true);
      // The restarted server runs without the plugin: switching its module on loads it again.
      await startServer();
      expect(await restarting()).toEqual(['sso']);
    });

    it('is not set for a module that alone does not decide about the plugin', async () => {
      jest.spyOn(PluginService, 'getPlugins').mockReturnValue([plugin('door', ['sso', 'wago'])]);
      await startServer();
      // 'wago' is not granted, so the plugin stays unloaded whatever happens to 'sso'.
      expect(await restarting()).toEqual([]);
    });

    it('is not set for a quarantined plugin or while plugins are disabled', async () => {
      jest.spyOn(PluginService, 'getPlugins').mockReturnValue([plugin('door', ['sso'])]);
      expect(await restarting()).toEqual([]);

      await startServer();
      jest.spyOn(PluginService, 'isPluginQuarantined').mockReturnValue(true);
      expect(await restarting()).toEqual([]);
    });
  });
});
