import { createHash } from 'crypto';
import { ValidationPipe } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { ExecutionContextHost } from '@nestjs/core/helpers/execution-context-host';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { Test } from '@nestjs/testing';
import { AuthenticatedRequest, DualAuthGuard, EffectivePermissionsGuard } from '@attraccess/plugins-backend-sdk';
import { projectAdministrationAuditEvent } from '../audit/policies/administration';
import { AUDIT_RECORDER } from '../audit/recorder/audit-event';
import { PluginLicenseWatcher } from '../plugin-system/license/plugin-license-watcher.service';
import { PluginModule } from '../plugin-system/plugin.module';
import { PluginService } from '../plugin-system/plugin.service';
import { LICENSE_KEY_CHANGED_EVENT } from '../settings/constants';
import type { LicenseKeyCheck, StoredLicenseCheck } from '../settings/license-key-check';
import { SettingsService } from '../settings/settings.service';
import { AddLicenseKeyDto } from './dtos/license-key.dto';
import { LicenseKeysController } from './license-keys.controller';
import { LicenseKeysService, MAX_LICENSE_KEYS } from './license-keys.service';
import { LicenseService, NON_PROFIT_LICENSE_KEY } from './license.service';

jest.mock('@licenso/client', () => ({ verifyLicense: jest.fn() }));
import { verifyLicense } from '@licenso/client';

const idOf = (key: string) => createHash('sha256').update(key).digest('hex').slice(0, 12);
const req = { user: { id: 7 } } as AuthenticatedRequest;

describe('license key administration', () => {
  let stored: string[];
  let managed: { instanceId: string; version: number; keys: { lid: string; key: string }[] } | null;
  let controller: LicenseKeysController;
  let licenses: LicenseService;
  let events: { emit: jest.Mock };
  let audit: { record: jest.Mock };
  let keyCheck: LicenseKeyCheck;
  let storedCheck: StoredLicenseCheck;

  beforeEach(async () => {
    stored = [];
    managed = null;
    events = { emit: jest.fn() };
    audit = { record: jest.fn().mockResolvedValue({ status: 'recorded' }) };
    (verifyLicense as jest.Mock).mockImplementation(async (key: string) =>
      key.startsWith('expired')
        ? { valid: false, reason: 'Expired', payload: { cfg: { modules: {} } } }
        : { valid: true, payload: { cfg: { modules: { [key.split('-')[0]]: true } } } },
    );
    const settings = {
      getLicenseKeys: jest.fn(async () => [...stored]),
      getManagedLicenseKeyState: jest.fn(async () => managed),
      updateLicenseKeys: jest.fn(async (change: (keys: string[]) => string[]) => {
        stored = change([...stored]);
      }),
      getUrl: jest.fn(async () => 'https://attraccess.example'),
      getDisabledLicenseModules: jest.fn(async () => []),
      useLicenseChecks: jest.fn((checks: { key: LicenseKeyCheck; stored: StoredLicenseCheck }) => {
        keyCheck = checks.key;
        storedCheck = checks.stored;
      }),
    };
    const config = { LICENSO_PUBLIC_KEY: 'public' };
    const moduleRef = await Test.createTestingModule({
      controllers: [LicenseKeysController],
      providers: [
        LicenseKeysService,
        LicenseService,
        { provide: SettingsService, useValue: settings },
        { provide: ConfigService, useValue: { get: () => config, getOrThrow: () => config } },
        { provide: EventEmitter2, useValue: events },
        { provide: AUDIT_RECORDER, useValue: audit },
      ],
    }).compile();
    controller = moduleRef.get(LicenseKeysController);
    licenses = moduleRef.get(LicenseService);
    await moduleRef.init();
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it.each(['list', 'add', 'remove'] as const)('requires system.settings.manage to %s', (method) => {
    const handler = LicenseKeysController.prototype[method];
    expect(Reflect.getMetadata(GUARDS_METADATA, handler)).toEqual(
      expect.arrayContaining([DualAuthGuard, EffectivePermissionsGuard]),
    );
    const request = { user: { id: 1, effectivePermissions: new Set(['resources.read']) } };
    const check = () =>
      new EffectivePermissionsGuard(new Reflector()).canActivate(
        new ExecutionContextHost([request], LicenseKeysController, handler),
      );
    expect(check).toThrow('Insufficient permissions');
    request.user.effectivePermissions.add('system.settings.manage');
    expect(check()).toBe(true);
  });

  it('refuses an invalid key of the setup and checks it for the address stored with it', async () => {
    await expect(keyCheck('expired-key', null)).rejects.toMatchObject({ response: { code: 'LICENSE_KEY_INVALID' } });
    await keyCheck('sso-key', 'https://new.example/');
    expect(verifyLicense).toHaveBeenLastCalledWith('sso-key', 'public', expect.stringContaining('new.example'));
  });

  it('tells the setup whether the stored keys give a valid license, pasted or from the license server', async () => {
    expect(await storedCheck()).toBe(false);
    stored = ['expired-key'];
    expect(await storedCheck()).toBe(false);
    managed = { instanceId: 'inst', version: 1, keys: [{ lid: 'l', key: 'sso-key' }] };
    expect(await storedCheck()).toBe(true);
  });

  it('trims the key and refuses a blank one', async () => {
    const pipe = new ValidationPipe({ transform: true });
    const transform = (key: unknown) => pipe.transform({ key }, { type: 'body', metatype: AddLicenseKeyDto });
    await expect(transform('  sso-key \n')).resolves.toMatchObject({ key: 'sso-key' });
    await expect(transform('   ')).rejects.toThrow();
    await expect(transform(undefined)).rejects.toThrow();
  });

  it('verifies, stores and announces an added key and lists it without its text', async () => {
    const added = await controller.add({ key: 'reservations-secret' }, req);

    expect(verifyLicense).toHaveBeenCalledWith('reservations-secret', 'public', 'attraccess.example');
    expect(stored).toEqual(['reservations-secret']);
    expect(added).toEqual({
      id: idOf('reservations-secret'),
      kind: 'commercial',
      valid: true,
      modules: ['reservations'],
      usageLimits: {},
      source: 'manual',
    });
    expect(events.emit).toHaveBeenCalledWith(LICENSE_KEY_CHANGED_EVENT);
    expect(await controller.list()).toEqual([added]);
    expect(JSON.stringify([added, await controller.list()])).not.toContain('secret');
  });

  it('records add and remove with the key id and kind, in a shape the audit log accepts, never the key', async () => {
    await controller.add({ key: 'reservations-secret' }, req);
    await controller.remove(idOf('reservations-secret'), req);

    const events = audit.record.mock.calls.map(([event]) => event);
    expect(events.map((event) => [event.action, event.details.licenseKeyId, event.details.licenseKeyKind])).toEqual([
      ['settings.license_key.added', idOf('reservations-secret'), 'commercial'],
      ['settings.license_key.removed', idOf('reservations-secret'), 'commercial'],
    ]);
    for (const event of events) {
      expect(
        projectAdministrationAuditEvent({
          action: event.action,
          actorId: event.actor.id,
          subjectType: event.subject.type,
          subjectId: event.subject.id,
          details: event.details,
        }),
      ).not.toBeNull();
    }
    expect(JSON.stringify(events)).not.toContain('secret');
  });

  it('rejects a key that does not verify with 400 and the reason, and stores nothing', async () => {
    await expect(controller.add({ key: 'expired-key' }, req)).rejects.toMatchObject({
      status: 400,
      response: { code: 'LICENSE_KEY_INVALID', reason: 'Expired' },
    });
    expect(stored).toEqual([]);
    expect(events.emit).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('rejects a stored key with 409, also one that has expired since', async () => {
    stored = ['sso-key', 'expired-key'];
    for (const key of stored) {
      await expect(controller.add({ key }, req)).rejects.toMatchObject({ status: 409 });
    }
    expect(stored).toHaveLength(2);
    expect(events.emit).not.toHaveBeenCalled();
  });

  it(`stores at most ${MAX_LICENSE_KEYS} keys`, async () => {
    stored = Array.from({ length: MAX_LICENSE_KEYS - 1 }, (_, index) => `sso-${index}`);
    await controller.add({ key: 'sso-last' }, req);
    await expect(controller.add({ key: 'sso-surplus' }, req)).rejects.toMatchObject({
      status: 400,
      response: { code: 'LICENSE_KEY_LIMIT_REACHED' },
    });
    expect(stored).toHaveLength(MAX_LICENSE_KEYS);
  });

  it('checks again when the keys are written, for requests that were verified at the same time', async () => {
    const [first, second] = await Promise.allSettled([
      controller.add({ key: 'sso-twice' }, req),
      controller.add({ key: 'sso-twice' }, req),
    ]);
    const settled = [first, second];
    expect(settled.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(settled.find((result) => result.status === 'rejected')).toMatchObject({ reason: { status: 409 } });
    expect(stored).toEqual(['sso-twice']);
    expect(events.emit).toHaveBeenCalledTimes(1);

    stored = Array.from({ length: MAX_LICENSE_KEYS - 1 }, (_, index) => `sso-${index}`);
    const results = await Promise.allSettled([
      controller.add({ key: 'sso-a' }, req),
      controller.add({ key: 'sso-b' }, req),
    ]);
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.find((result) => result.status === 'rejected')).toMatchObject({
      reason: { response: { code: 'LICENSE_KEY_LIMIT_REACHED' } },
    });
    expect(stored).toHaveLength(MAX_LICENSE_KEYS);
  });

  it('removes one key by id and answers 404 for an unknown id', async () => {
    stored = ['sso-key', NON_PROFIT_LICENSE_KEY];
    await controller.remove(idOf('sso-key'), req);
    expect(stored).toEqual([NON_PROFIT_LICENSE_KEY]);
    expect(events.emit).toHaveBeenCalledWith(LICENSE_KEY_CHANGED_EVENT);

    events.emit.mockClear();
    await expect(controller.remove(idOf('sso-key'), req)).rejects.toMatchObject({ status: 404 });
    expect(events.emit).not.toHaveBeenCalled();
  });

  describe('managed keys', () => {
    beforeEach(() => {
      managed = { instanceId: 'inst', version: 1, keys: [{ lid: 'lid-7', key: 'billing-managed' }] };
    });

    it('lists them as managed with their license id, next to manual keys', async () => {
      stored = ['sso-key'];
      const list = await controller.list();
      expect(list.map(({ id, source, licenseId }) => ({ id, source, licenseId }))).toEqual([
        { id: idOf('sso-key'), source: 'manual', licenseId: undefined },
        { id: idOf('billing-managed'), source: 'managed', licenseId: 'lid-7' },
      ]);
    });

    it('refuses to remove one with 409 LICENSE_KEY_MANAGED and changes nothing', async () => {
      stored = ['sso-key'];
      await expect(controller.remove(idOf('billing-managed'), req)).rejects.toMatchObject({
        status: 409,
        response: expect.objectContaining({ code: 'LICENSE_KEY_MANAGED' }),
      });
      expect(stored).toEqual(['sso-key']);
      expect(events.emit).not.toHaveBeenCalled();
    });

    it('does not count them against the limit of manual keys', async () => {
      stored = Array.from({ length: MAX_LICENSE_KEYS - 1 }, (_, i) => `sso-${i}`);
      await expect(controller.add({ key: 'reservations-x' }, req)).resolves.toBeDefined();
      expect(stored).toHaveLength(MAX_LICENSE_KEYS);
    });

    it('still removes a manual copy of the same key text', async () => {
      stored = ['billing-managed'];
      await controller.remove(idOf('billing-managed'), req);
      expect(stored).toEqual([]);
    });
  });

  describe('plugin restart after a change', () => {
    const restarts = async (loadedModules: string[] | null, change: () => Promise<unknown>) => {
      jest.spyOn(PluginService, 'licenseDecisionChanges').mockImplementation((next) => {
        const loads = (modules?: string[]) => !!modules?.includes('reservations');
        return loads(next?.valid ? next.modules : undefined) !== loads(loadedModules ?? undefined);
      });
      PluginModule.configure({ DISABLE_PLUGINS: false });
      const pluginService = { requestRestart: jest.fn() };
      const watcher = new PluginLicenseWatcher({ get: () => licenses } as never, pluginService as never);
      await change();
      expect(events.emit).toHaveBeenCalledWith(LICENSE_KEY_CHANGED_EVENT);
      await watcher.onLicenseKeyChanged();
      return pluginService.requestRestart.mock.calls.length > 0;
    };

    afterEach(() => jest.restoreAllMocks());

    it('restarts when a reservations key is added next to the community key', async () => {
      stored = [NON_PROFIT_LICENSE_KEY];
      expect(await restarts(['sso'], () => controller.add({ key: 'reservations-key' }, req))).toBe(true);
    });

    it('does not restart for a key that changes no load decision', async () => {
      stored = [NON_PROFIT_LICENSE_KEY];
      expect(await restarts(['sso'], () => controller.add({ key: 'wago-key' }, req))).toBe(false);
    });

    it('restarts when the last key granting reservations is removed', async () => {
      stored = [NON_PROFIT_LICENSE_KEY, 'reservations-key'];
      expect(await restarts(['reservations'], () => controller.remove(idOf('reservations-key'), req))).toBe(true);
    });

    it('does not restart while another key still grants reservations', async () => {
      stored = ['reservations-a', 'reservations-b'];
      expect(await restarts(['reservations'], () => controller.remove(idOf('reservations-a'), req))).toBe(false);
    });

    it('restarts when every key is removed', async () => {
      stored = ['reservations-key'];
      expect(await restarts(['reservations'], () => controller.remove(idOf('reservations-key'), req))).toBe(true);
    });

    it('does not restart into a start that would fail because no remaining key is valid', async () => {
      stored = ['reservations-key', 'expired-key'];
      expect(await restarts(['reservations'], () => controller.remove(idOf('reservations-key'), req))).toBe(false);
    });
  });
});
