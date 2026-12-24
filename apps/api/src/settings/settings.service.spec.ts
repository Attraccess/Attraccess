import { EventEmitter2 } from '@nestjs/event-emitter';
import { validate } from 'class-validator';
import { UpdateAppSettingsDto } from './dto/update-app-settings.dto';
import { Test } from '@nestjs/testing';
import { SettingsService } from './settings.service';
import { SettingsStoreService } from './settings-store.service';
import { SETUP_ACCOUNT_STATS } from './settings-rows.port';
import { SERVER_SETTINGS_DEFAULTS } from './server-settings';
import { ServerSettingsService } from './server-settings.service';
import { SmtpSettingsService } from './smtp-settings.service';
import {
  APP_PARENT,
  APP_KEYS,
  APP_URL_CHANGED_EVENT,
  LICENSE_KEY_CHANGED_EVENT,
  AUTH_PARENT,
  AUTH_KEYS,
  MESSAGING_PARENT,
  MESSAGING_KEYS,
  RATE_LIMIT_DEFAULTS,
  MESSAGING_RATE_LIMIT_DEFAULTS,
  METRICS_KEYS,
  METRICS_PARENT,
  METRICS_SLOW_QUERY_THRESHOLD_DEFAULT_SECONDS,
  METRICS_TOGGLE_DEFAULTS,
  METRICS_TOGGLE_KEYS,
} from './constants';
import { METRICS_TOGGLE_INVALIDATOR } from './metrics-toggle-invalidator.token';

describe('SettingsService', () => {
  let service: SettingsService;
  let serverSettings: { refresh: jest.Mock; update: jest.Mock };
  let events: { emit: jest.Mock };
  let store: {
    getPlainSetting: jest.Mock;
    getSecretSetting: jest.Mock;
    setPlainSetting: jest.Mock;
    setSecretSetting: jest.Mock;
    forget: jest.Mock;
    withLockedSecrets: jest.Mock;
  };
  let smtpSettings: { getSettings: jest.Mock };
  let accounts: { countAccounts: jest.Mock; countVerifiedAccounts: jest.Mock; isSetupCompleted: jest.Mock };
  let invalidator: { refresh: jest.Mock };

  beforeEach(async () => {
    events = { emit: jest.fn() };
    store = {
      getPlainSetting: jest.fn().mockResolvedValue(null),
      getSecretSetting: jest.fn().mockResolvedValue({ configured: false, value: null }),
      setPlainSetting: jest.fn().mockResolvedValue(undefined),
      setSecretSetting: jest.fn().mockResolvedValue(undefined),
      forget: jest.fn(),
      withLockedSecrets: jest.fn(),
    };
    smtpSettings = { getSettings: jest.fn() };
    accounts = {
      countAccounts: jest.fn(),
      countVerifiedAccounts: jest.fn(),
      isSetupCompleted: jest.fn().mockResolvedValue(false),
    };
    invalidator = { refresh: jest.fn().mockResolvedValue(undefined) };

    serverSettings = { refresh: jest.fn(async () => SERVER_SETTINGS_DEFAULTS), update: jest.fn() };
    const moduleRef = await Test.createTestingModule({
      providers: [
        SettingsService,
        { provide: EventEmitter2, useValue: events },
        { provide: SettingsStoreService, useValue: store },
        { provide: SmtpSettingsService, useValue: smtpSettings },
        { provide: ServerSettingsService, useValue: serverSettings },
        { provide: SETUP_ACCOUNT_STATS, useValue: accounts },
        { provide: METRICS_TOGGLE_INVALIDATOR, useValue: invalidator },
      ],
    }).compile();

    service = moduleRef.get(SettingsService);
  });

  it('updates only supplied application settings and permits explicit clearing of stored secrets', async () => {
    await service.updateSystemSettings({ app: { url: 'https://workspace.test' } });
    expect(store.setPlainSetting).toHaveBeenCalledTimes(1);
    expect(store.setPlainSetting).toHaveBeenCalledWith(APP_PARENT, APP_KEYS.url, 'https://workspace.test');
    expect(store.setSecretSetting).not.toHaveBeenCalled();
    expect(store.withLockedSecrets).not.toHaveBeenCalled();
    const write = jest.fn();
    store.withLockedSecrets.mockImplementation(async (_lock, work) => work({ read: async () => 'stored', write }));
    await service.updateSystemSettings({ app: { url: null, publicInternetUrl: null, licenseKey: null } });
    expect(store.setPlainSetting).toHaveBeenCalledWith(APP_PARENT, APP_KEYS.url, null);
    expect(store.setPlainSetting).toHaveBeenCalledWith(APP_PARENT, APP_KEYS.publicInternetUrl, null);
    expect(write).toHaveBeenCalledWith(APP_PARENT, APP_KEYS.licenseKey, null);
    expect(write).toHaveBeenCalledWith(APP_PARENT, APP_KEYS.licenseKeys, null);
  });

  it('reads the stored URL past the cache, so a URL another API node saved is seen at once', async () => {
    store.getPlainSetting.mockImplementation(async (_parent, key) =>
      key === APP_KEYS.url && store.forget.mock.calls.length > 0 ? 'https://new.example' : 'https://cached.example',
    );
    await expect(service.getStoredUrl()).resolves.toBe('https://new.example');
    expect(store.forget).toHaveBeenCalledWith(APP_PARENT, APP_KEYS.url);
  });

  it('announces a changed application URL, and nothing when the URL stays the same', async () => {
    let url: string | null = 'https://old.example';
    store.getPlainSetting.mockImplementation(async (_parent, key) => (key === APP_KEYS.url ? url : null));
    store.setPlainSetting.mockImplementation(async (_parent, key, value) => {
      if (key === APP_KEYS.url) url = value;
    });
    await service.updateSystemSettings({ app: { url: 'https://old.example' } });
    await service.updateSystemSettings({ app: { publicInternetUrl: 'https://public.example' } });
    expect(events.emit).not.toHaveBeenCalledWith(APP_URL_CHANGED_EVENT);
    await service.updateSystemSettings({ app: { url: 'https://new.example' } });
    expect(events.emit).toHaveBeenCalledWith(APP_URL_CHANGED_EVENT);
    expect(events.emit).toHaveBeenCalledTimes(1);
  });

  it('announces a stored URL although a later setting of the request fails', async () => {
    let url: string | null = null;
    store.getPlainSetting.mockImplementation(async (_parent, key) => (key === APP_KEYS.url ? url : null));
    store.setPlainSetting.mockImplementation(async (_parent, key, value) => {
      if (key !== APP_KEYS.url) throw new Error('no database');
      url = value;
    });
    const app = { url: 'https://new.example', publicInternetUrl: 'https://public.example' };
    await expect(service.updateSystemSettings({ app })).rejects.toThrow('no database');
    expect(events.emit).toHaveBeenCalledWith(APP_URL_CHANGED_EVENT);
  });

  describe('license keys', () => {
    let secrets: Map<string, string>;
    beforeEach(() => {
      secrets = new Map();
      store.getSecretSetting.mockImplementation(async (_parent, key) => ({
        configured: secrets.has(key),
        value: secrets.get(key) ?? null,
      }));
      store.setSecretSetting.mockImplementation(async (_parent, key, value) => {
        if (value === null) secrets.delete(key);
        else secrets.set(key, value);
      });
      // A transaction on the stored secrets: its writes apply only when the work succeeds.
      store.withLockedSecrets.mockImplementation(async (_lock, work) => {
        const copy = new Map(secrets);
        const result = await work({
          read: async (_parent: string, key: string) => copy.get(key) ?? null,
          write: async (_parent: string, key: string, value: string | null) => {
            if (value === null) copy.delete(key);
            else copy.set(key, value);
          },
        });
        secrets = copy;
        return result;
      });
    });

    it('reads the single key of an earlier version as a list of one', async () => {
      secrets.set(APP_KEYS.licenseKey, 'old-key');
      expect(await service.getLicenseKeys()).toEqual(['old-key']);
      expect((await service.getAppSettings()).licenseKeyConfigured).toBe(true);
    });

    it('ignores a leftover old single key once the list exists', async () => {
      secrets.set(APP_KEYS.licenseKeys, JSON.stringify(['new-key']));
      secrets.set(APP_KEYS.licenseKey, 'old-key');
      expect(await service.getLicenseKeys()).toEqual(['new-key']);
    });

    it('changes the keys under the license key lock and drops the cached keys afterwards', async () => {
      await service.updateLicenseKeys((keys) => [...keys, 'new-key']);
      expect(store.withLockedSecrets).toHaveBeenCalledWith('licenseKeys', expect.any(Function));
      expect(store.forget).toHaveBeenCalledWith('app', APP_KEYS.licenseKeys);
      expect(store.forget).toHaveBeenCalledWith('app', APP_KEYS.licenseKey);
    });

    it('writes nothing when the transaction fails', async () => {
      secrets.set(APP_KEYS.licenseKey, 'old-key');
      // The change runs and writes, then the commit fails: none of its writes may stay.
      store.withLockedSecrets.mockImplementationOnce(async (_lock, work) => {
        const copy = new Map(secrets);
        await work({
          read: async (_parent: string, key: string) => copy.get(key) ?? null,
          write: async (_parent: string, key: string, value: string | null) => {
            if (value === null) copy.delete(key);
            else copy.set(key, value);
          },
        });
        expect(copy.get(APP_KEYS.licenseKeys)).toBe(JSON.stringify(['old-key', 'new-key']));
        throw new Error('connection lost');
      });
      await expect(service.updateLicenseKeys((keys) => [...keys, 'new-key'])).rejects.toThrow('connection lost');
      expect(await service.getLicenseKeys()).toEqual(['old-key']);
    });

    it('moves the old single key into the list on the first change', async () => {
      secrets.set(APP_KEYS.licenseKey, 'old-key');
      await service.updateLicenseKeys((keys) => [...keys, 'new-key']);
      expect(await service.getLicenseKeys()).toEqual(['old-key', 'new-key']);
      expect(secrets.has(APP_KEYS.licenseKey)).toBe(false);
    });

    it('replaces all keys with the one of a settings update', async () => {
      secrets.set(APP_KEYS.licenseKeys, JSON.stringify(['a', 'b']));
      await service.updateSystemSettings({ app: { licenseKey: '  c  ' } });
      expect(await service.getLicenseKeys()).toEqual(['c']);
    });

    it('counts keys from the license server as a configured license', async () => {
      secrets.set(
        APP_KEYS.managedLicenseKeys,
        JSON.stringify({ instanceId: 'inst', version: 1, keys: [{ lid: 'l', key: 'managed-key' }] }),
      );
      expect((await service.getAppSettings()).licenseKeyConfigured).toBe(true);

      secrets.set(APP_KEYS.managedLicenseKeys, JSON.stringify({ instanceId: 'inst', version: 2, keys: [] }));
      expect((await service.getAppSettings()).licenseKeyConfigured).toBe(false);
    });

    it('reports no license once the last key is removed, even with a leftover old setting', async () => {
      secrets.set(APP_KEYS.licenseKey, 'old-key');
      await service.updateLicenseKeys(() => []);
      expect(await service.getLicenseKeys()).toEqual([]);
      expect((await service.getAppSettings()).licenseKeyConfigured).toBe(false);
    });

    it('keeps both changes of two concurrent writes, and later writes work after a refused one', async () => {
      await Promise.all([
        service.updateLicenseKeys((keys) => [...keys, 'a']),
        service.updateLicenseKeys((keys) => [...keys, 'b']),
      ]);
      await expect(
        service.updateLicenseKeys(() => {
          throw new Error('refused');
        }),
      ).rejects.toThrow('refused');
      await service.updateLicenseKeys((keys) => [...keys, 'c']);
      expect(await service.getLicenseKeys()).toEqual(['a', 'b', 'c']);
    });

    it('treats a stored value that is not a list as one (broken) key rather than as no license', async () => {
      secrets.set(APP_KEYS.licenseKeys, 'undecryptable');
      expect(await service.getLicenseKeys()).toEqual(['undecryptable']);
    });
  });

  it('defaults existing readers to German, persists the selected language, and falls back to English for corrupt values', async () => {
    expect(await service.getDefaultLanguage()).toBe('de');
    await service.updateSystemSettings({ app: { defaultLanguage: 'en' } });
    expect(store.setPlainSetting).toHaveBeenCalledWith(APP_PARENT, APP_KEYS.defaultLanguage, 'en');
    store.getPlainSetting.mockResolvedValue('unexpected');
    expect(await service.getDefaultLanguage()).toBe('en');
  });

  it.each([
    [null, 'de'],
    ['', 'en'],
    ['de-DE', 'de'],
    [' DE_at ', 'de'],
    ['de-123', 'de'],
    ['en-US', 'en'],
    ['fr-FR', 'en'],
    ['de-!!!', 'en'],
    ['de-', 'en'],
    ['de--DE', 'en'],
    ['de-Latn-DE', 'de'],
    ['de-DE-u-co-phonebk', 'de'],
    ['de-CH-1901', 'de'],
    ['de_DE_extraextra', 'en'],
    ['de-u-12', 'en'],
    ['de-t-12', 'en'],
    ['de-u-ca-ca-12', 'en'],
  ])('resolves stored language %s in both read methods', async (stored, expected) => {
    store.getPlainSetting.mockResolvedValue(stored);
    expect(await service.getDefaultLanguage()).toBe(expected);
    expect(await service.getSystemLanguage()).toEqual({ defaultLanguage: expected, configured: stored !== null });
    expect((await service.getAppSettings()).defaultLanguage).toBe(expected);
  });

  it('retains the legacy saved choice until a system default is saved, including an empty legacy value', async () => {
    const values = new Map<string, string>([['attractap_language', 'en']]);
    store.getPlainSetting.mockImplementation(async (_parent, key) => values.get(key) ?? null);
    store.setPlainSetting.mockImplementation(async (_parent, key, value) => {
      values.set(key, value);
    });
    expect(await service.getDefaultLanguage()).toBe('en');
    values.set('attractap_language', '');
    expect(await service.getDefaultLanguage()).toBe('en');
    await service.updateSystemSettings({ app: { defaultLanguage: 'de' } });
    expect(await service.getDefaultLanguage()).toBe('de');
    expect((await service.getAppSettings()).defaultLanguage).toBe('de');
    expect(await service.resolveLanguage(undefined)).toBe('de');
    expect(await service.resolveLanguage('en-US')).toBe('en');
  });

  it.each(['de', 'en'] as const)('uses %s only as the fallback for user translations', async (fallback) => {
    store.getPlainSetting.mockResolvedValue(fallback);
    expect(await service.resolveLanguage('en-GB')).toBe('en');
    expect(await service.resolveLanguage('DE_at')).toBe('de');
    for (const locale of [undefined, null, '', 'fr-FR', 'de-u-12', 'en-!!!']) {
      expect(await service.resolveLanguage(locale)).toBe(fallback);
    }
  });

  it('announces a license key change after every setting of the request is stored', async () => {
    smtpSettings.getSettings.mockResolvedValue({});
    const updateSmtp = jest.spyOn(service, 'updateSmtpSettings').mockResolvedValue(undefined);
    await service.updateSystemSettings({ app: { licenseKey: 'key' }, smtp: { host: 'mail.test' } } as never);
    expect(events.emit).toHaveBeenCalledWith(LICENSE_KEY_CHANGED_EVENT);
    expect(updateSmtp.mock.invocationCallOrder[0]).toBeLessThan(events.emit.mock.invocationCallOrder[0]);

    events.emit.mockClear();
    await service.updateSystemSettings({ app: { licenseKey: null } });
    expect(events.emit).toHaveBeenCalledWith(LICENSE_KEY_CHANGED_EVENT);

    events.emit.mockClear();
    await service.updateSystemSettings({ app: { url: 'https://workspace.test' } });
    expect(events.emit).not.toHaveBeenCalledWith(LICENSE_KEY_CHANGED_EVENT);
  });

  it('stores nothing of a request with an invalid license key', async () => {
    const check = jest.fn().mockRejectedValue(new Error('not valid'));
    service.useLicenseChecks({ key: check, stored: async () => false });
    store.setPlainSetting.mockClear();
    await expect(
      service.updateSystemSettings({ app: { url: 'https://workspace.test', licenseKey: ' wrong ' } }),
    ).rejects.toThrow('not valid');
    expect(check).toHaveBeenCalledWith('wrong', 'https://workspace.test');
    expect(store.setPlainSetting).not.toHaveBeenCalled();
  });

  it('announces only successfully persisted language changes', async () => {
    await service.updateSystemSettings({ app: { defaultLanguage: 'en' } });
    expect(events.emit).toHaveBeenCalledWith('settings.default-language', 'en');
    events.emit.mockClear();
    store.setPlainSetting.mockRejectedValueOnce(new Error('storage unavailable'));
    await expect(service.updateSystemSettings({ app: { defaultLanguage: 'de' } })).rejects.toThrow(
      'storage unavailable',
    );
    expect(events.emit).not.toHaveBeenCalled();
  });

  it.each(['de-DE', 'de-', 'fr', '', null])('rejects invalid new language selections %s', async (value) => {
    const dto = Object.assign(new UpdateAppSettingsDto(), { defaultLanguage: value });
    expect(await validate(dto)).toEqual(
      expect.arrayContaining([expect.objectContaining({ property: 'defaultLanguage' })]),
    );
  });
  it.each(['de', 'en'])('accepts canonical new language selection %s', async (value) => {
    expect(await validate(Object.assign(new UpdateAppSettingsDto(), { defaultLanguage: value }))).toEqual([]);
  });

  it('persists every authentication rate-limit option and returns the resolved policy', async () => {
    const values = new Map<string, string>();
    store.setPlainSetting.mockImplementation(async (parent, key, value) => {
      values.set(`${parent}:${key}`, value);
    });
    store.getPlainSetting.mockImplementation(async (parent, key) => values.get(`${parent}:${key}`) ?? null);
    const policy = {
      maxAttempts: 6,
      windowSeconds: 120,
      lockoutDurationSeconds: 300,
      exponentialBackoff: true,
      backoffMultiplier: 2.5,
    };
    expect(await service.updateAuthRateLimitSettings(policy)).toEqual(policy);
    expect(store.setPlainSetting).toHaveBeenCalledTimes(5);
    expect(store.setPlainSetting).toHaveBeenCalledWith(AUTH_PARENT, AUTH_KEYS.rateLimitExponentialBackoff, 'true');
    expect(await service.updateAuthRateLimitSettings({ exponentialBackoff: false })).toEqual({
      ...policy,
      exponentialBackoff: false,
    });
  });

  it.each([null, '', 'invalid', '0', '-2', 'Infinity'])(
    'falls back safely for invalid stored limits: %s',
    async (value) => {
      store.getPlainSetting.mockResolvedValue(value);
      expect(await service.getAuthRateLimitSettings()).toEqual(RATE_LIMIT_DEFAULTS);
      expect(await service.getMessagingRateLimitSettings()).toEqual(MESSAGING_RATE_LIMIT_DEFAULTS);
    },
  );

  it('stores message and contact limits independently without clearing omitted values', async () => {
    const values = new Map<string, string>();
    store.setPlainSetting.mockImplementation(async (parent, key, value) => {
      values.set(`${parent}:${key}`, value);
    });
    store.getPlainSetting.mockImplementation(async (parent, key) => values.get(`${parent}:${key}`) ?? null);
    const policy = { sendMaxPerWindow: 20, sendWindowSeconds: 60, contactMaxPerWindow: 8, contactWindowSeconds: 300 };
    expect(await service.updateMessagingRateLimitSettings(policy)).toEqual(policy);
    store.setPlainSetting.mockClear();
    expect(await service.updateMessagingRateLimitSettings({ contactMaxPerWindow: 4 })).toEqual({
      ...policy,
      contactMaxPerWindow: 4,
    });
    expect(store.setPlainSetting).toHaveBeenCalledTimes(1);
    expect(store.setPlainSetting).toHaveBeenCalledWith(MESSAGING_PARENT, MESSAGING_KEYS.contactRateLimitMax, '4');
  });

  it('offers the setup endpoints only while no account exists, not to an unverified first administrator', async () => {
    accounts.countVerifiedAccounts.mockResolvedValue(0);
    accounts.countAccounts.mockResolvedValue(0);
    expect(await service.isFirstTimeSetupAvailable()).toBe(true);
    accounts.countAccounts.mockResolvedValue(1);
    expect(await service.isFirstTimeSetupAvailable()).toBe(false);
  });

  describe('getFirstTimeSetupStatus', () => {
    it('marks unauthenticated SMTP as complete when its required settings are configured', async () => {
      jest.spyOn(service, 'getAppSettings').mockResolvedValue({
        url: 'https://attraccess.example',
        publicInternetUrl: null,
        licenseKeyConfigured: true,
      });
      smtpSettings.getSettings.mockResolvedValue({
        service: 'SMTP',
        host: 'smtp.example',
        port: 587,
        user: null,
        passConfigured: false,
        from: 'noreply@attraccess.example',
      });
      accounts.countAccounts.mockResolvedValue(0);
      accounts.countVerifiedAccounts.mockResolvedValue(0);

      const status = await service.getFirstTimeSetupStatus();

      expect(status.stepsCompleted.smtp).toBe(true);
    });

    it('reports the license as a step of its own, done only when the stored keys are valid', async () => {
      smtpSettings.getSettings.mockResolvedValue({});
      accounts.countAccounts.mockResolvedValue(0);
      accounts.countVerifiedAccounts.mockResolvedValue(0);
      const appSettings = jest.spyOn(service, 'getAppSettings');
      const stored = jest.fn().mockResolvedValue(false);
      service.useLicenseChecks({ key: jest.fn(), stored });

      // A key is stored, but it is not valid.
      appSettings.mockResolvedValue({ url: 'https://a.example', publicInternetUrl: null, licenseKeyConfigured: true });
      expect((await service.getFirstTimeSetupStatus()).stepsCompleted).toMatchObject({ app: true, license: false });

      stored.mockResolvedValue(true);
      appSettings.mockResolvedValue({ url: null, publicInternetUrl: null, licenseKeyConfigured: true });
      expect((await service.getFirstTimeSetupStatus()).stepsCompleted).toMatchObject({ app: false, license: true });
    });

    it('tells whether the license is valid only while the setup is available', async () => {
      smtpSettings.getSettings.mockResolvedValue({});
      service.useLicenseChecks({ key: jest.fn(), stored: async () => true });
      accounts.countAccounts.mockResolvedValue(1);
      accounts.countVerifiedAccounts.mockResolvedValue(0);
      expect(await service.getFirstTimeSetupStatus()).toMatchObject({
        available: true,
        stepsCompleted: { license: true },
      });
      accounts.countVerifiedAccounts.mockResolvedValue(1);
      expect(await service.getFirstTimeSetupStatus()).toMatchObject({
        available: false,
        stepsCompleted: { license: false },
      });
    });

    it('reports the stored address while there is no user, and nothing afterwards', async () => {
      smtpSettings.getSettings.mockResolvedValue({});
      accounts.countAccounts.mockResolvedValue(0);
      accounts.countVerifiedAccounts.mockResolvedValue(0);
      expect(await service.getFirstTimeSetupStatus()).toMatchObject({ url: null });
      jest.spyOn(service, 'getAppSettings').mockResolvedValue({
        url: 'https://device.example',
        publicInternetUrl: null,
        licenseKeyConfigured: false,
      });
      expect(await service.getFirstTimeSetupStatus()).toMatchObject({
        url: 'https://device.example',
        publicInternetUrl: null,
      });
      accounts.countAccounts.mockResolvedValue(1);
      expect(await service.getFirstTimeSetupStatus()).toMatchObject({ url: null });
    });
  });

  it.each([
    { count: 0, verified: 0, available: true, first: true },
    { count: 1, verified: 0, available: true, first: false },
    { count: 1, verified: 1, available: false, first: false },
    { count: 2, verified: 0, available: false, first: false },
  ])(
    'reports the setup without a record: $count accounts, $verified verified',
    async ({ count, verified, available, first }) => {
      smtpSettings.getSettings.mockResolvedValue({});
      accounts.countAccounts.mockResolvedValue(count);
      accounts.countVerifiedAccounts.mockResolvedValue(verified);

      expect(await service.getFirstTimeSetupStatus()).toMatchObject({
        available,
        stepsCompleted: { admin: count > 0, adminEmailVerified: verified > 0 },
      });
      expect(await service.isFirstTimeSetupAvailable()).toBe(first);
    },
  );

  describe('once the setup is recorded as completed', () => {
    beforeEach(() => {
      smtpSettings.getSettings.mockResolvedValue({});
      accounts.isSetupCompleted.mockResolvedValue(true);
      jest.spyOn(service, 'getAppSettings').mockResolvedValue({
        url: 'https://device.example',
        publicInternetUrl: 'https://public.example',
        licenseKeyConfigured: false,
      });
    });

    it.each([0, 1])('reports the setup as done with %i accounts, none verified', async (count) => {
      service.useLicenseChecks({ key: jest.fn(), stored: async () => true });
      accounts.countAccounts.mockResolvedValue(count);
      accounts.countVerifiedAccounts.mockResolvedValue(0);

      expect(await service.getFirstTimeSetupStatus()).toMatchObject({
        available: false,
        url: null,
        publicInternetUrl: null,
        stepsCompleted: { license: false, admin: true, adminEmailVerified: true },
      });
      expect(await service.isFirstTimeSetupAvailable()).toBe(false);
    });
  });

  describe('getMetricsToggles', () => {
    it('returns defaults when no values are stored', async () => {
      const toggles = await service.getMetricsToggles();
      expect(toggles).toEqual(METRICS_TOGGLE_DEFAULTS);
    });

    it('returns stored true/false strings parsed correctly', async () => {
      store.getPlainSetting.mockImplementation(async (parent: string, key: string) => {
        if (parent !== METRICS_PARENT) return null;
        if (key === METRICS_TOGGLE_KEYS.http) return 'false';
        if (key === METRICS_TOGGLE_KEYS.db) return 'true';
        return null;
      });

      const toggles = await service.getMetricsToggles();

      expect(toggles.http).toBe(false);
      expect(toggles.db).toBe(true);
      expect(toggles.ws).toBe(METRICS_TOGGLE_DEFAULTS.ws);
    });
  });

  describe('updateMetricsToggles', () => {
    it('writes only provided keys and skips undefined', async () => {
      await service.updateMetricsToggles({ db: true });

      expect(store.setPlainSetting).toHaveBeenCalledTimes(1);
      expect(store.setPlainSetting).toHaveBeenCalledWith(METRICS_PARENT, METRICS_TOGGLE_KEYS.db, 'true');
    });

    it('writes false explicitly when value is false', async () => {
      await service.updateMetricsToggles({ http: false });

      expect(store.setPlainSetting).toHaveBeenCalledWith(METRICS_PARENT, METRICS_TOGGLE_KEYS.http, 'false');
    });

    it('invokes the toggle invalidator after writes', async () => {
      await service.updateMetricsToggles({ ws: false });

      expect(invalidator.refresh).toHaveBeenCalledTimes(1);
    });

    it('returns the freshly read toggles after writing', async () => {
      const stored: Record<string, string | null> = {};
      store.setPlainSetting.mockImplementation(async (_parent: string, key: string, value: string) => {
        stored[key] = value;
      });
      store.getPlainSetting.mockImplementation(async (_parent: string, key: string) => stored[key] ?? null);

      const result = await service.updateMetricsToggles({ db: true });

      expect(result.db).toBe(true);
    });
  });

  describe('slow query threshold', () => {
    it('returns the default when no value is stored', async () => {
      store.getPlainSetting.mockResolvedValue(null);

      await expect(service.getMetricsSlowQueryThresholdSeconds()).resolves.toBe(
        METRICS_SLOW_QUERY_THRESHOLD_DEFAULT_SECONDS,
      );
    });

    it('parses the stored numeric string', async () => {
      store.getPlainSetting.mockImplementation(async (_parent: string, key: string) =>
        key === METRICS_KEYS.slowQueryThresholdSeconds ? '1.5' : null,
      );

      await expect(service.getMetricsSlowQueryThresholdSeconds()).resolves.toBe(1.5);
    });

    it('falls back to default for invalid stored values', async () => {
      store.getPlainSetting.mockImplementation(async (_parent: string, key: string) =>
        key === METRICS_KEYS.slowQueryThresholdSeconds ? 'not-a-number' : null,
      );

      await expect(service.getMetricsSlowQueryThresholdSeconds()).resolves.toBe(
        METRICS_SLOW_QUERY_THRESHOLD_DEFAULT_SECONDS,
      );
    });

    it('writes the threshold and refreshes the toggle invalidator', async () => {
      await service.setMetricsSlowQueryThresholdSeconds(2);

      expect(store.setPlainSetting).toHaveBeenCalledWith(METRICS_PARENT, METRICS_KEYS.slowQueryThresholdSeconds, '2');
      expect(invalidator.refresh).toHaveBeenCalledTimes(1);
    });
  });
});
