import { Logger } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { LicenseError, LicenseModuleType, LicenseService, LicenseUsageLimitType } from './license.service';
import { SettingsService } from '../settings/settings.service';

// Mock dynamic ESM import of @licenso/client used inside LicenseService
jest.mock('@licenso/client', () => ({
  verifyLicense: jest.fn(),
}));

import { verifyLicense } from '@licenso/client';
import { AppConfigType } from '../config/app.config';
import { LicenseRefusalCode } from '@attraccess/application-models';

describe('LicenseService', () => {
  let service: LicenseService;
  let configServiceGetMock: jest.Mock;
  let settingsServiceGetLicenseKeysMock: jest.Mock;
  let managedStateMock: jest.Mock;
  let settingsServiceGetBackendUrlMock: jest.Mock;
  let developmentKeysMock: jest.Mock;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        LicenseService,
        {
          provide: ConfigService,
          useValue: {
            get: (configServiceGetMock = jest.fn()),
          },
        },
        {
          provide: SettingsService,
          useValue: {
            getLicenseKeys: (settingsServiceGetLicenseKeysMock = jest.fn()),
            getManagedLicenseKeyState: (managedStateMock = jest.fn().mockResolvedValue(null)),
            getUrl: (settingsServiceGetBackendUrlMock = jest.fn().mockResolvedValue(null)),
            getDevelopmentLicenseKeys: (developmentKeysMock = jest.fn().mockResolvedValue(['test-key'])),
            getDisabledLicenseModules: jest.fn().mockResolvedValue([]),
          },
        },
      ],
    }).compile();

    service = module.get<LicenseService>(LicenseService);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  const NON_PROFIT_KEY =
    'I AM USING THIS SOFTWARE ONLY FOR NON-PROFIT AND COMPLY TO ALL TERMS OF THE LICENSE.md at https://github.com/Attraccess/Attraccess/blob/main/LICENSE.md';

  const baseAppConfig = {
    LICENSO_PUBLIC_KEY: 'public-key',
  } as AppConfigType;

  it('never reads the TEST keys of `pnpm serve --license` outside development builds', async () => {
    configServiceGetMock.mockReturnValue({ ...baseAppConfig });
    settingsServiceGetLicenseKeysMock.mockResolvedValue([NON_PROFIT_KEY]);
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);

    const states = await service.getLicenseKeyStates();
    await service.verifyStoredKeysAtStartup();

    expect(states.map((state) => state.source)).toEqual(['manual']);
    await expect(service.usesDevelopmentLicense()).resolves.toBe(false);
    expect(developmentKeysMock).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalledWith(expect.stringContaining('Development build'));
    warn.mockRestore();
  });

  it('throws LicenseError when app config is missing', async () => {
    configServiceGetMock.mockReturnValue(undefined);
    settingsServiceGetLicenseKeysMock.mockResolvedValue([]);

    await expect(service.getLicenseData()).rejects.toThrow(LicenseError);
    await expect(service.getLicenseData()).rejects.toThrow('Application configuration not loaded');
    await expect(service.getLicenseData()).rejects.toMatchObject({ code: LicenseRefusalCode.NotValid });
  });

  it('refuses with LICENSE_KEY_NOT_CONFIGURED when no key is stored, keeping the reason', async () => {
    configServiceGetMock.mockReturnValue({ ...baseAppConfig });
    settingsServiceGetLicenseKeysMock.mockResolvedValue([]);

    await expect(service.verifyLicense({ modules: [LicenseModuleType.SSO] })).rejects.toMatchObject({
      reason: 'LICENSE_KEY_NOT_CONFIGURED',
      code: LicenseRefusalCode.KeyNotConfigured,
    });
  });

  it('returns non-profit full-access license data when LICENSE_KEY is the non-profit phrase', async () => {
    configServiceGetMock.mockReturnValue({ ...baseAppConfig });
    settingsServiceGetLicenseKeysMock.mockResolvedValue([NON_PROFIT_KEY]);

    const data = await service.getLicenseData();

    expect(data.valid).toBe(true);
    expect(data.isNonProfit).toBe(true);
    expect(data.modules.sort()).toEqual(Object.values(LicenseModuleType).sort());
    // All usage limits should be Infinity
    Object.values(LicenseUsageLimitType).forEach((ul) => {
      expect(data.usageLimits[ul]).toBe(Infinity);
    });
  });

  it('returns mapped license data from licenso verifyLicense (standard flow)', async () => {
    (verifyLicense as jest.Mock).mockResolvedValue({
      valid: true,
      reason: undefined,
      payload: {
        cfg: {
          modules: { attractap: true, sso: false },
          usageLimits: { [LicenseUsageLimitType.RESOURCES]: 10 },
        },
      },
    });
    configServiceGetMock.mockReturnValue({ ...baseAppConfig });
    settingsServiceGetLicenseKeysMock.mockResolvedValue(['standard-key']);
    settingsServiceGetBackendUrlMock.mockResolvedValue('https://frontend.example');
    const data = await service.getLicenseData();

    expect(verifyLicense).toHaveBeenCalledWith('standard-key', 'public-key', 'frontend.example');
    expect(data.valid).toBe(true);
    expect(data.isNonProfit).toBe(false);
    expect(data.modules).toEqual([LicenseModuleType.ATTRACTAP]);
    expect(data.usageLimits[LicenseUsageLimitType.RESOURCES]).toBe(10);
    expect(data.usageLimits[LicenseUsageLimitType.USERS] ?? undefined).toBeUndefined();
  });

  it('uses app URL for licenso device id', async () => {
    (verifyLicense as jest.Mock).mockResolvedValue({
      valid: true,
      reason: undefined,
      payload: {
        cfg: {
          modules: { attractap: true },
          usageLimits: {},
        },
      },
    });
    configServiceGetMock.mockReturnValue({ ...baseAppConfig });
    settingsServiceGetLicenseKeysMock.mockResolvedValue(['standard-key']);
    settingsServiceGetBackendUrlMock.mockResolvedValue('https://api.mycompany.com');

    const data = await service.getLicenseData();

    expect(verifyLicense).toHaveBeenCalledWith('standard-key', 'public-key', 'api.mycompany.com');
    expect(data.valid).toBe(true);
  });

  it('verifyLicense throws when license is invalid', async () => {
    (verifyLicense as jest.Mock).mockResolvedValue({
      valid: false,
      reason: 'EXPIRED',
      payload: { cfg: { modules: {}, usageLimits: {} } },
    });
    configServiceGetMock.mockReturnValue({ ...baseAppConfig });
    settingsServiceGetLicenseKeysMock.mockResolvedValue(['standard-key']);
    settingsServiceGetBackendUrlMock.mockResolvedValue('https://frontend.example');

    await expect(service.verifyLicense()).rejects.toThrow(LicenseError);
    await expect(service.verifyLicense()).rejects.toThrow('EXPIRED');
    await expect(service.verifyLicense()).rejects.toMatchObject({
      reason: 'EXPIRED',
      code: LicenseRefusalCode.NotValid,
    });
  });

  it('verifyLicense returns data when requirements are not provided', async () => {
    (verifyLicense as jest.Mock).mockResolvedValue({
      valid: true,
      reason: undefined,
      payload: { cfg: { modules: { attractap: true }, usageLimits: {} } },
    });
    configServiceGetMock.mockReturnValue({ ...baseAppConfig });
    settingsServiceGetLicenseKeysMock.mockResolvedValue(['standard-key']);
    settingsServiceGetBackendUrlMock.mockResolvedValue('https://frontend.example');

    const data = await service.verifyLicense();
    expect(data.valid).toBe(true);
  });

  it('verifyLicense throws when required module is missing from license', async () => {
    (verifyLicense as jest.Mock).mockResolvedValue({
      valid: true,
      reason: undefined,
      payload: { cfg: { modules: { attractap: true, sso: false }, usageLimits: {} } },
    });
    configServiceGetMock.mockReturnValue({ ...baseAppConfig });
    settingsServiceGetLicenseKeysMock.mockResolvedValue(['standard-key']);
    settingsServiceGetBackendUrlMock.mockResolvedValue('https://frontend.example');

    await expect(service.verifyLicense({ modules: [LicenseModuleType.SSO] })).rejects.toThrow(
      'Trying to use module(s) that are not included in the license: sso',
    );
    await expect(service.verifyLicense({ modules: [LicenseModuleType.SSO] })).rejects.toMatchObject({
      code: LicenseRefusalCode.ModuleMissing,
      modules: ['sso'],
    });
  });

  it('verifyLicense allows when usage is below the limit', async () => {
    (verifyLicense as jest.Mock).mockResolvedValue({
      valid: true,
      reason: undefined,
      payload: {
        cfg: {
          modules: { attractap: true },
          usageLimits: { [LicenseUsageLimitType.RESOURCES]: 5 },
        },
      },
    });
    configServiceGetMock.mockReturnValue({ ...baseAppConfig });
    settingsServiceGetLicenseKeysMock.mockResolvedValue(['standard-key']);
    settingsServiceGetBackendUrlMock.mockResolvedValue('https://frontend.example');

    const data = await service.verifyLicense({
      usageLimits: { [LicenseUsageLimitType.RESOURCES]: 4 },
    });
    expect(data.valid).toBe(true);
  });

  it('verifyLicense throws when usage reaches the limit', async () => {
    (verifyLicense as jest.Mock).mockResolvedValue({
      valid: true,
      reason: undefined,
      payload: {
        cfg: {
          modules: { attractap: true },
          usageLimits: { [LicenseUsageLimitType.USERS]: 10 },
        },
      },
    });
    configServiceGetMock.mockReturnValue({ ...baseAppConfig });
    settingsServiceGetLicenseKeysMock.mockResolvedValue(['standard-key']);
    settingsServiceGetBackendUrlMock.mockResolvedValue('https://frontend.example');

    await expect(service.verifyLicense({ usageLimits: { [LicenseUsageLimitType.USERS]: 10 } })).rejects.toThrow(
      'Trying to use more than the allowed amount of users',
    );
    await expect(service.verifyLicense({ usageLimits: { [LicenseUsageLimitType.USERS]: 10 } })).rejects.toMatchObject({
      code: LicenseRefusalCode.UsageLimitReached,
      usageLimits: ['users'],
    });
  });

  it('verifyLicense does not crash when usageLimits in requirements is undefined', async () => {
    (verifyLicense as jest.Mock).mockResolvedValue({
      valid: true,
      reason: undefined,
      payload: { cfg: { modules: { attractap: true }, usageLimits: {} } },
    });
    configServiceGetMock.mockReturnValue({ ...baseAppConfig });
    settingsServiceGetLicenseKeysMock.mockResolvedValue(['standard-key']);
    settingsServiceGetBackendUrlMock.mockResolvedValue('https://frontend.example');

    await expect(service.verifyLicense({ modules: [LicenseModuleType.ATTRACTAP] })).resolves.toMatchObject({
      valid: true,
    });
  });

  it('never grants plugin modules with the non-profit key', async () => {
    configServiceGetMock.mockReturnValue({ ...baseAppConfig });
    settingsServiceGetLicenseKeysMock.mockResolvedValue([NON_PROFIT_KEY]);

    const data = await service.getLicenseData();

    expect(data.modules).not.toContain('wago');
    expect(data.modules).not.toContain('reservations');
    await expect(service.verifyLicense({ modules: ['wago'] })).rejects.toThrow(
      'Trying to use module(s) that are not included in the license: wago',
    );
  });

  it('grants a plugin module that a Licenso license contains', async () => {
    (verifyLicense as jest.Mock).mockResolvedValue({
      valid: true,
      payload: { cfg: { modules: { wago: true, attractap: false }, usageLimits: {} } },
    });
    configServiceGetMock.mockReturnValue({ ...baseAppConfig });
    settingsServiceGetLicenseKeysMock.mockResolvedValue(['standard-key']);

    await expect(service.verifyLicense({ modules: ['wago'] })).resolves.toMatchObject({ modules: ['wago'] });
    await expect(service.verifyLicense({ modules: ['wago', 'attractap'] })).rejects.toThrow('attractap');
  });

  describe('managed license keys', () => {
    beforeEach(() => {
      configServiceGetMock.mockReturnValue({ LICENSO_PUBLIC_KEY: 'public' });
      (verifyLicense as jest.Mock).mockImplementation(async (key: string) => ({
        valid: true,
        payload: { cfg: { modules: { [key.split('-')[0]]: true } } },
      }));
    });

    it('counts managed keys next to manual ones, marked with their source and license id', async () => {
      settingsServiceGetLicenseKeysMock.mockResolvedValue(['sso-manual']);
      managedStateMock.mockResolvedValue({
        instanceId: 'inst',
        version: 2,
        keys: [{ lid: 'lid-1', key: 'billing-managed' }],
      });

      const states = await service.getLicenseKeyStates();
      expect(states.map(({ source, licenseId }) => ({ source, licenseId }))).toEqual([
        { source: 'manual', licenseId: undefined },
        { source: 'managed', licenseId: 'lid-1' },
      ]);
      expect((await service.getLicenseData()).modules.sort()).toEqual(['billing', 'sso']);
    });

    it('starts with only a managed key stored, and refuses when none verifies', async () => {
      settingsServiceGetLicenseKeysMock.mockResolvedValue([]);
      managedStateMock.mockResolvedValue({ instanceId: 'inst', version: 1, keys: [{ lid: 'l', key: 'sso-managed' }] });
      await expect(service.verifyStoredKeysAtStartup()).resolves.toBeUndefined();

      (verifyLicense as jest.Mock).mockResolvedValue({
        valid: false,
        reason: 'Expired',
        payload: { cfg: { modules: {} } },
      });
      // Another key: the verified states of the first one are reused for a minute.
      managedStateMock.mockResolvedValue({ instanceId: 'inst', version: 2, keys: [{ lid: 'l', key: 'sso-renewed' }] });
      await expect(service.verifyStoredKeysAtStartup()).rejects.toThrow('LICENSE_ERROR');
    });
  });

  describe('several license keys', () => {
    type Payload = { modules: Record<string, boolean>; usageLimits?: Record<string, number>; exp?: number };
    const licenses: Record<string, Payload> = {
      // Limits a paid key might state: the community key next to it keeps usage unlimited all the same.
      reservations: { modules: { reservations: true }, usageLimits: { users: 5, resources: 3 } },
      noLimits: { modules: { reservations: true } },
      minusOne: { modules: {}, usageLimits: { users: -1, resources: 1 } },
      base: { modules: { attractap: true, sso: true }, usageLimits: { users: 10, resources: 5 } },
      bigger: { modules: { attractap: true }, usageLimits: { users: 50, resources: 2 } },
      zero: { modules: {}, usageLimits: { users: 0, resources: 7 } },
    };

    beforeEach(() => {
      configServiceGetMock.mockReturnValue({ ...baseAppConfig });
      (verifyLicense as jest.Mock).mockImplementation(async (key: string) => {
        if (key === 'throws') throw new Error('secret: throws');
        if (key === 'garbage') return { valid: false, reason: 'Unexpected token in "garbage" is not valid JSON' };
        if (key === 'expired') {
          return { valid: false, reason: 'Expired', payload: { exp: 1000, cfg: { modules: { wago: true } } } };
        }
        const { exp, ...cfg } = licenses[key];
        return { valid: true, payload: { exp, cfg } };
      });
    });

    let logged: jest.SpyInstance[] = [];
    afterEach(() => {
      for (const spy of logged) spy.mockRestore();
      logged = [];
    });

    const dataFor = (...keys: string[]) => {
      settingsServiceGetLicenseKeysMock.mockResolvedValue(keys);
      return service.getLicenseData();
    };

    it('keeps core modules and unlimited usage next to a reservations-only key', async () => {
      const data = await dataFor(NON_PROFIT_KEY, 'reservations');

      expect(data.valid).toBe(true);
      expect(data.isNonProfit).toBe(true);
      expect(data.modules.sort()).toEqual([...Object.values(LicenseModuleType), 'reservations'].sort());
      expect(data.usageLimits).toEqual({ users: Infinity, resources: Infinity });
      await expect(
        service.verifyLicense({ modules: ['reservations', 'sso'], usageLimits: { users: 1e9, resources: 1e9 } }),
      ).resolves.toMatchObject({ valid: true });
    });

    it('takes the union of modules and the most generous value of each limit', async () => {
      const data = await dataFor('base', 'bigger');
      expect(data.modules).toEqual(['attractap', 'sso']);
      expect(data.usageLimits).toEqual({ users: 50, resources: 5 });
      expect(data.isNonProfit).toBe(false);
    });

    it('leaves the limits of a paid key as they are next to a module-only key, and adds the module', async () => {
      const data = await dataFor('base', 'noLimits');
      expect(data.usageLimits).toEqual({ users: 10, resources: 5 });
      expect(data.modules.sort()).toEqual(['attractap', 'reservations', 'sso']);
      // The module-only key neither raises nor lowers a limit: usage at the paid limit is still refused.
      await expect(service.verifyLicense({ usageLimits: { users: 10 } })).rejects.toThrow('allowed amount');
      await expect(
        service.verifyLicense({ modules: ['reservations'], usageLimits: { users: 9 } }),
      ).resolves.toBeTruthy();
    });

    it('treats a limit that no valid key sets as unlimited, as before', async () => {
      const data = await dataFor('noLimits');
      expect(data.usageLimits).toEqual({});
      await expect(
        service.verifyLicense({ modules: ['reservations'], usageLimits: { users: 1e9, resources: 1e9 } }),
      ).resolves.toMatchObject({ valid: true });
    });

    it.each([
      ['sets a limit to 0', 'zero', { users: Infinity, resources: 7 }],
      ['sets a limit to -1', 'minusOne', { users: Infinity, resources: 5 }],
    ])('makes a limit unlimited when one valid key %s', async (_label, other, expected) => {
      expect((await dataFor('base', other)).usageLimits).toEqual(expected);
    });

    it.each(['expired', 'throws', 'garbage'])('ignores a key that is %s', async (bad) => {
      const data = await dataFor(bad, 'base');
      expect(data).toEqual({
        valid: true,
        modules: ['attractap', 'sso'],
        usageLimits: { users: 10, resources: 5 },
        isNonProfit: false,
      });
    });

    it('is invalid with the first reason when no stored key verifies, and grants nothing', async () => {
      expect(await dataFor('expired', 'throws')).toEqual({
        valid: false,
        reason: 'Expired',
        modules: [],
        usageLimits: {},
        isNonProfit: false,
      });
      await expect(service.verifyLicense()).rejects.toThrow('Expired');
    });

    describe('startup check', () => {
      let warn: jest.SpyInstance;
      beforeEach(() => {
        warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
      });
      afterEach(() => warn.mockRestore());

      it('starts without keys', async () => {
        settingsServiceGetLicenseKeysMock.mockResolvedValue([]);
        await expect(service.verifyStoredKeysAtStartup()).resolves.toBeUndefined();
      });

      it('starts when one key is valid and warns about the others by id only', async () => {
        settingsServiceGetLicenseKeysMock.mockResolvedValue(['expired', 'base']);
        await expect(service.verifyStoredKeysAtStartup()).resolves.toBeUndefined();
        expect(warn).toHaveBeenCalledTimes(1);
        expect(warn.mock.calls[0][0]).toMatch(/^License key [0-9a-f]{12} is not valid \(Expired\)/);
        expect(warn.mock.calls[0][0]).not.toContain('expired');
      });

      it('refuses to start when keys are stored and none is valid', async () => {
        settingsServiceGetLicenseKeysMock.mockResolvedValue(['expired', 'throws']);
        const error = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
        try {
          await expect(service.verifyStoredKeysAtStartup()).rejects.toThrow(new LicenseError('Expired'));
          await expect(service.verifyStoredKeysAtStartup()).rejects.toMatchObject({
            code: LicenseRefusalCode.NotValid,
          });
        } finally {
          error.mockRestore();
        }
      });
    });

    it('is not configured without keys', async () => {
      expect(await dataFor()).toMatchObject({ valid: false, reason: 'LICENSE_KEY_NOT_CONFIGURED', modules: [] });
    });

    it('adds balena once', async () => {
      process.env.BALENA_DEVICE_UUID = 'device';
      try {
        const data = await dataFor(NON_PROFIT_KEY, 'reservations', 'base');
        expect(data.modules.filter((module) => module === 'balena')).toHaveLength(1);
      } finally {
        delete process.env.BALENA_DEVICE_UUID;
      }
    });

    it('reports each key on its own, never with its text, even in a failure reason or the log', async () => {
      logged = [
        jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined),
        jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined),
        jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined),
      ];
      licenses['dated'] = { modules: { wago: true }, usageLimits: { users: 3 }, exp: 4102444800 };
      settingsServiceGetLicenseKeysMock.mockResolvedValue([NON_PROFIT_KEY, 'expired', 'garbage', 'throws', 'dated']);

      const states = await service.getLicenseKeyStates();

      expect(states.map(({ kind, valid, reason }) => [kind, valid, reason])).toEqual([
        ['nonProfit', true, undefined],
        ['commercial', false, 'Expired'],
        ['commercial', false, 'LICENSE_VERIFICATION_FAILED'],
        ['commercial', false, 'LICENSE_VERIFICATION_FAILED'],
        ['commercial', true, undefined],
      ]);
      expect(states[1]).toMatchObject({ modules: [], usageLimits: {}, expiresAt: '1970-01-01T00:16:40.000Z' });
      expect(states[4]).toMatchObject({
        modules: ['wago'],
        usageLimits: { users: 3 },
        expiresAt: '2100-01-01T00:00:00.000Z',
      });
      for (const state of states) expect(state.id).toMatch(/^[0-9a-f]{12}$/);
      expect(new Set(states.map((state) => state.id)).size).toBe(states.length);
      expect(JSON.stringify(states)).not.toMatch(/garbage|throws|NON-PROFIT/);
      expect(logged[0]).toHaveBeenCalledWith(expect.stringContaining(states[3].id));
      const logText = JSON.stringify(logged.flatMap((spy) => spy.mock.calls));
      expect(logText).not.toMatch(/garbage|throws|secret|NON-PROFIT/);
    });
  });

  describe('reuse of verified keys', () => {
    const start = Date.parse('2026-06-01T00:00:00.000Z');
    /** Like Licenso: refused from the second after `exp`. */
    const expiringAt = (expMs: number) =>
      (verifyLicense as jest.Mock).mockImplementation(async () => {
        const payload = { exp: expMs / 1000, cfg: { modules: { sso: true } } };
        return payload.exp < Math.floor(Date.now() / 1000)
          ? { valid: false, reason: 'Expired', payload }
          : { valid: true, payload };
      });

    beforeEach(() => {
      jest.useFakeTimers({ now: start });
      configServiceGetMock.mockReturnValue(baseAppConfig);
      settingsServiceGetLicenseKeysMock.mockResolvedValue(['key-a']);
      settingsServiceGetBackendUrlMock.mockResolvedValue('https://att.example');
    });
    afterEach(() => jest.useRealTimers());

    it('verifies the stored keys once while nothing changes', async () => {
      expiringAt(start + 3600_000);
      await service.getLicenseData();
      await service.getLicenseKeyStates();
      await service.verifyLicense({ modules: ['sso'] });
      expect(verifyLicense).toHaveBeenCalledTimes(1);
    });

    it('verifies again after at most a minute', async () => {
      expiringAt(start + 3600_000);
      await service.getLicenseData();
      jest.setSystemTime(start + 59_999);
      await service.getLicenseData();
      expect(verifyLicense).toHaveBeenCalledTimes(1);
      jest.setSystemTime(start + 60_000);
      await service.getLicenseData();
      expect(verifyLicense).toHaveBeenCalledTimes(2);
    });

    it('turns a key invalid the moment it expires, not when the minute is over', async () => {
      expiringAt(start + 10_000);
      expect((await service.getLicenseData()).valid).toBe(true);
      jest.setSystemTime(start + 10_999);
      expect((await service.getLicenseData()).valid).toBe(true);
      expect(verifyLicense).toHaveBeenCalledTimes(1);
      jest.setSystemTime(start + 11_000);
      await expect(service.getLicenseData()).resolves.toMatchObject({ valid: false, reason: 'Expired' });
    });

    it('sees a change of the keys, the managed keys or the URL at once', async () => {
      expiringAt(start + 3600_000);
      await service.getLicenseData();
      settingsServiceGetLicenseKeysMock.mockResolvedValue(['key-a', 'key-b']);
      expect(await service.getLicenseKeyStates()).toHaveLength(2);
      managedStateMock.mockResolvedValue({ instanceId: 'i', version: 1, keys: [{ lid: 'l', key: 'key-c' }] });
      expect(await service.getLicenseKeyStates()).toHaveLength(3);
      settingsServiceGetBackendUrlMock.mockResolvedValue('https://moved.example');
      await service.getLicenseKeyStates();
      expect((verifyLicense as jest.Mock).mock.calls.at(-1)).toEqual(['key-c', 'public-key', 'moved.example']);
      expect(verifyLicense).toHaveBeenCalledTimes(1 + 2 + 3 + 3);
    });

    it('hands out copies, so a caller cannot change the reused states', async () => {
      expiringAt(start + 3600_000);
      (await service.getLicenseKeyStates())[0].valid = false;
      expect((await service.getLicenseKeyStates())[0].valid).toBe(true);
    });
  });
});
