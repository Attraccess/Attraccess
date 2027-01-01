import { SystemLanguageDto } from './dto/system-language.dto';
import { BadRequestException, Inject, Injectable, Optional } from '@nestjs/common';

import SMTPTransport from 'nodemailer/lib/smtp-transport';

import { normalizeDeviceLanguage } from '../attractap/language/device-language';
import { auditSettingsUpdateSchema, readAuditSettings } from '../audit/audit.config';

import {
  APP_KEYS,
  APP_PARENT,
  METRICS_KEYS,
  METRICS_PARENT,
  METRICS_SLOW_QUERY_THRESHOLD_DEFAULT_SECONDS,
  METRICS_TOGGLE_DEFAULTS,
  METRICS_TOGGLE_KEYS,
  MetricsSubsystem,
  AUTH_KEYS,
  AUTH_PARENT,
  APP_URL_CHANGED_EVENT,
  AUDIT_SETTINGS_CHANGED_EVENT,
  LICENSE_KEY_CHANGED_EVENT,
  MESSAGING_KEYS,
  MESSAGING_PARENT,
  MESSAGING_RATE_LIMIT_DEFAULTS,
  MessagingRateLimitPolicy,
  RATE_LIMIT_DEFAULTS,
  RateLimitPolicy,
  RESOURCES_KEYS,
  RESOURCES_PARENT,
  RESOURCE_ACTIVITY_VISIBILITY_DEFAULT,
  RESOURCE_ACTIVITY_VISIBILITY_VALUES,
  RESOURCE_LIST_VISIBILITY_DEFAULT,
  RESOURCE_LIST_VISIBILITY_VALUES,
  ResourceListVisibility,
  ResourceActivityVisibility,
} from './constants';

import { SmtpSettingsDto } from './dto/smtp-settings.dto';
import { UpdateSmtpSettingsDto } from './dto/update-smtp-settings.dto';
import { METRICS_TOGGLE_INVALIDATOR, MetricsToggleInvalidator } from './metrics-toggle-invalidator.token';
import { EventEmitter2 } from '@nestjs/event-emitter';

import type { LicenseKeyCheck, StoredLicenseCheck } from './license-key-check';
import {
  changeStoredLicenseKeys,
  forgetLicenseSettings,
  readManagedLicenseKeyState,
  readDevelopmentLicenseKeySetting,
  readStoredLicenseKeys,
  writeManagedLicenseKeyState,
  type ManagedLicenseKeyState,
} from './license-key-storage';
import { changeLicenseModuleSwitch, readDisabledLicenseModules } from './license-module-storage';
import { SETUP_ACCOUNT_STATS, SetupAccountStats } from './settings-rows.port';
import { ServerSettingsService } from './server-settings.service';
import { SettingsStoreService } from './settings-store.service';

import { SmtpSettingsInternal, SmtpSettingsService } from './smtp-settings.service';

import { isSmtpSetupComplete } from './smtp-setup-complete';
import { AppSettingsDto } from './dto/app-settings.dto';

import { FirstTimeSetupStatusDto, FirstTimeSetupStepsDto } from './dto/first-time-setup-status.dto';

import { SystemSettingsDto } from './dto/system-settings.dto';
import { UpdateAppSettingsDto } from './dto/update-app-settings.dto';
import { UpdateSystemSettingsDto } from './dto/update-system-settings.dto';

import { randomBytes } from 'crypto';

import { MetricsTogglesDto } from './dto/metrics-toggles.dto';

import { UpdateMetricsTogglesDto } from './dto/update-metrics-toggles.dto';
import { AuthRateLimitSettingsDto } from './dto/auth-rate-limit-settings.dto';
import { MessagingRateLimitSettingsDto } from './dto/messaging-rate-limit-settings.dto';
import { UpdateAuthRateLimitSettingsDto } from './dto/update-auth-rate-limit-settings.dto';
import { UpdateMessagingRateLimitSettingsDto } from './dto/update-messaging-rate-limit-settings.dto';

import { ResourceVisibilitySettingsDto } from './dto/resource-visibility-settings.dto';
import { UpdateResourceVisibilitySettingsDto } from './dto/update-resource-visibility-settings.dto';

export function parsePositiveInt(raw: string | null, fallback: number): number {
  if (raw === null || raw === undefined || raw === '') {
    return fallback;
  }
  const parsed = parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed < 1) {
    return fallback;
  }
  return parsed;
}

export function parsePositiveFloat(raw: string | null, fallback: number): number {
  if (raw === null || raw === undefined || raw === '') {
    return fallback;
  }
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 1) {
    return fallback;
  }
  return parsed;
}

@Injectable()
export class SettingsService {
  private licenseKeyWrites: Promise<unknown> = Promise.resolve();
  private licenseKeyCheck: LicenseKeyCheck | null = null;
  private storedLicenseCheck: StoredLicenseCheck | null = null;

  constructor(
    @Inject(SETUP_ACCOUNT_STATS)
    protected readonly accounts: SetupAccountStats,
    protected readonly settingsStore: SettingsStoreService,
    protected readonly smtpSettingsService: SmtpSettingsService,
    protected readonly serverSettingsService: ServerSettingsService,
    @Optional()
    @Inject(METRICS_TOGGLE_INVALIDATOR)
    protected readonly metricsToggleInvalidator: MetricsToggleInvalidator | null = null,
    @Optional()
    @Inject(EventEmitter2)
    private readonly eventEmitter?: EventEmitter2,
  ) {}

  getAuditSettings() {
    return readAuditSettings(this.settingsStore);
  }

  async updateAuditSettings(update: unknown) {
    const parsed = auditSettingsUpdateSchema.safeParse(update);
    if (!parsed.success) throw new BadRequestException('Invalid audit settings');
    for (const [key, value] of Object.entries(parsed.data)) {
      if (value !== undefined) await this.settingsStore.setPlainSetting('audit', key, JSON.stringify(value));
    }
    this.eventEmitter?.emit(AUDIT_SETTINGS_CHANGED_EVENT);
    return this.getAuditSettings();
  }

  async getSmtpSettings(): Promise<SmtpSettingsDto> {
    return this.smtpSettingsService.getSettings();
  }

  async updateSmtpSettings(update: UpdateSmtpSettingsDto, beforeStore?: () => Promise<void>): Promise<void> {
    return this.smtpSettingsService.updateSettings(update, beforeStore);
  }

  async getUrl(): Promise<string | null> {
    return this.settingsStore.getPlainSetting(APP_PARENT, APP_KEYS.url);
  }

  /** The URL as stored now, past this node's cache: another API node may have changed it a moment ago. */
  async getStoredUrl(): Promise<string | null> {
    this.settingsStore.forget(APP_PARENT, APP_KEYS.url);
    return this.getUrl();
  }

  async getPublicInternetUrl(): Promise<string | null> {
    return this.settingsStore.getPlainSetting(APP_PARENT, APP_KEYS.publicInternetUrl);
  }

  /** The manual keys: the ones an administrator entered. */
  async getLicenseKeys(): Promise<string[]> {
    return readStoredLicenseKeys(this.settingsStore);
  }

  /** The licensed modules an administrator switched off. */
  async getDisabledLicenseModules(): Promise<string[]> {
    return readDisabledLicenseModules(this.settingsStore);
  }

  /** Switches one licensed module on or off; returns whether it was on before. */
  async setLicenseModuleEnabled(module: string, enabled: boolean): Promise<boolean> {
    return changeLicenseModuleSwitch(this.settingsStore, module, enabled);
  }

  /** Drops the cached license keys and module switches, so the next read sees what another API node stored. */
  forgetCachedLicenseKeys(): void {
    forgetLicenseSettings(this.settingsStore);
  }

  /** The keys the license server manages (never touched by the manual key administration). */
  async getManagedLicenseKeyState(): Promise<ManagedLicenseKeyState | null> {
    return readManagedLicenseKeyState(this.settingsStore);
  }

  /** The TEST keys of `pnpm serve --license`; always empty in builds that do not accept TEST keys (test-licenses.gate.ts). */
  async getDevelopmentLicenseKeys(): Promise<string[]> {
    return readDevelopmentLicenseKeySetting(this.settingsStore);
  }

  async setManagedLicenseKeyState(state: ManagedLicenseKeyState | null): Promise<void> {
    await writeManagedLicenseKeyState(this.settingsStore, state);
  }

  /**
   * Replaces the stored license keys with what `change` makes of them. Each change reads the keys fresh inside a
   * transaction under a PostgreSQL advisory lock, so two requests, on this node or another, cannot overwrite each
   * other's change; `change` may throw to leave the keys untouched. Other nodes drop their cached keys through the
   * cluster bus (`LicenseKeyChangeRelay`).
   */
  updateLicenseKeys(change: (keys: string[]) => string[]): Promise<void> {
    // Chained as well, so this node's own changes queue here rather than on database connections.
    const write = this.licenseKeyWrites.then(async () => {
      try {
        await changeStoredLicenseKeys(this.settingsStore, change);
      } finally {
        this.forgetCachedLicenseKeys();
      }
    });
    this.licenseKeyWrites = write.catch(() => undefined);
    return write;
  }

  async getSmtpConfiguration(): Promise<SmtpSettingsInternal | null> {
    return this.smtpSettingsService.getConfiguration();
  }

  buildSmtpTransportOptions(config: SmtpSettingsInternal): SMTPTransport.Options {
    return this.smtpSettingsService.buildTransportOptions(config);
  }

  async isFirstTimeSetupAvailable(): Promise<boolean> {
    if (await this.accounts.isSetupCompleted()) return false;
    return (await this.accounts.countAccounts()) === 0;
  }

  async getFirstTimeSetupStatus(): Promise<FirstTimeSetupStatusDto> {
    const [app, smtp, licensed, userCount, verifiedAdminCount, completed] = await Promise.all([
      this.getAppSettings(),
      this.smtpSettingsService.getSettings(),
      this.storedLicenseCheck?.() ?? false,
      this.accounts.countAccounts(),
      this.accounts.countVerifiedAccounts(),
      this.accounts.isSetupCompleted(),
    ]);

    const adminEmailVerified = completed || (userCount > 0 && verifiedAdminCount > 0);
    const notStarted = !completed && userCount === 0;
    const available = notStarted || (userCount === 1 && !adminEmailVerified);

    const stepsCompleted: FirstTimeSetupStepsDto = {
      app: !!app.url?.trim(),
      smtp: isSmtpSetupComplete(smtp),
      // Anyone can read this status: a finished installation does not tell whether its license is valid.
      license: available && licensed,
      admin: completed || userCount > 0,
      adminEmailVerified,
    };

    return {
      available,
      stepsCompleted,
      url: notStarted ? (app.url ?? null) : null,
      publicInternetUrl: notStarted ? (app.publicInternetUrl ?? null) : null,
    };
  }

  async getSystemSettings(): Promise<SystemSettingsDto> {
    const [app, smtp, server] = await Promise.all([
      this.getAppSettings(),
      this.smtpSettingsService.getSettings(),
      this.serverSettingsService.refresh(),
    ]);
    return { app, smtp, server };
  }

  /** The license module depends on this one, so it hands its checks over when it starts. */
  useLicenseChecks(checks: { key: LicenseKeyCheck; stored: StoredLicenseCheck }): void {
    this.licenseKeyCheck = checks.key;
    this.storedLicenseCheck = checks.stored;
  }

  async updateSystemSettings(update: UpdateSystemSettingsDto, beforeMailStore?: () => Promise<void>) {
    // First: the server does not start again with an invalid key only, so it must not be stored.
    const licenseKey = update.app?.licenseKey?.trim();
    if (licenseKey) await this.licenseKeyCheck?.(licenseKey, update.app?.url ?? null);
    let licenseKeyStored = false;
    try {
      if (update.app) {
        await this.updateAppSettings(update.app);
        licenseKeyStored = Object.prototype.hasOwnProperty.call(update.app, 'licenseKey');
      }
      if (update.smtp) {
        await this.updateSmtpSettings(update.smtp, beforeMailStore);
      }
      if (update.server) {
        await this.serverSettingsService.update(update.server);
      }
    } finally {
      // Only after every setting of this request is stored (or failed): the event may restart the server.
      if (licenseKeyStored) this.eventEmitter?.emit(LICENSE_KEY_CHANGED_EVENT);
    }
    return this.getSystemSettings();
  }

  async getAppSettings(): Promise<AppSettingsDto> {
    const [url, publicInternetUrl, licenseKeys, managed, defaultLanguage] = await Promise.all([
      this.settingsStore.getPlainSetting(APP_PARENT, APP_KEYS.url),
      this.settingsStore.getPlainSetting(APP_PARENT, APP_KEYS.publicInternetUrl),
      this.getLicenseKeys(),
      this.getManagedLicenseKeyState(),
      this.getDefaultLanguage(),
    ]);

    return {
      url,
      publicInternetUrl,
      // A key the license server delivered counts as much as a pasted one.
      licenseKeyConfigured: licenseKeys.length > 0 || (managed?.keys.length ?? 0) > 0,
      // Missing values preserve the legacy German behavior; malformed stored values use English.
      defaultLanguage,
    };
  }

  async updateAppSettings(update: UpdateAppSettingsDto): Promise<void> {
    if (Object.prototype.hasOwnProperty.call(update, 'url')) {
      const before = await this.getUrl();
      await this.settingsStore.setPlainSetting(APP_PARENT, APP_KEYS.url, update.url ?? null);
      // The license server re-issues managed keys for the new device id at the next sync: it should come now.
      if ((await this.getUrl()) !== before) this.eventEmitter?.emit(APP_URL_CHANGED_EVENT);
    }
    if (Object.prototype.hasOwnProperty.call(update, 'publicInternetUrl')) {
      await this.settingsStore.setPlainSetting(
        APP_PARENT,
        APP_KEYS.publicInternetUrl,
        update.publicInternetUrl ?? null,
      );
    }
    if (Object.prototype.hasOwnProperty.call(update, 'licenseKey')) {
      // The single-key update (wizard, scripts) replaces every stored key.
      const licenseKey = update.licenseKey?.trim();
      await this.updateLicenseKeys(() => (licenseKey ? [licenseKey] : []));
    }
    if (update.defaultLanguage !== undefined) {
      await this.settingsStore.setPlainSetting(APP_PARENT, APP_KEYS.defaultLanguage, update.defaultLanguage);
      this.eventEmitter?.emit('settings.default-language', update.defaultLanguage);
    }
  }

  async getDefaultLanguage(): Promise<'en' | 'de'> {
    return (await this.getSystemLanguage()).defaultLanguage;
  }

  async getSystemLanguage(): Promise<SystemLanguageDto> {
    // Retain choices saved by earlier versions of the Attractap setting.
    const language =
      (await this.settingsStore.getPlainSetting(APP_PARENT, APP_KEYS.defaultLanguage)) ??
      (await this.settingsStore.getPlainSetting(APP_PARENT, 'attractap_language'));
    return {
      defaultLanguage: language === null ? 'de' : normalizeDeviceLanguage(language),
      configured: language !== null,
    };
  }

  /** Supported user locales take precedence; missing or unsupported preferences follow the system. */
  async resolveLanguage(locale: string | null | undefined): Promise<'en' | 'de'> {
    return normalizeDeviceLanguage(locale, await this.getDefaultLanguage());
  }

  async getMetricsApiKey(): Promise<{ value: string | null; configured: boolean }> {
    return this.settingsStore.getSecretSetting(METRICS_PARENT, METRICS_KEYS.apiKey);
  }

  async setMetricsApiKey(apiKey: string | null): Promise<void> {
    await this.settingsStore.setSecretSetting(METRICS_PARENT, METRICS_KEYS.apiKey, apiKey);
  }

  async generateMetricsApiKey(): Promise<{ apiKey: string }> {
    const apiKey = randomBytes(32).toString('base64url');
    await this.settingsStore.setSecretSetting(METRICS_PARENT, METRICS_KEYS.apiKey, apiKey);
    return { apiKey };
  }

  async getMetricsToggles(): Promise<MetricsTogglesDto> {
    const subsystems = Object.keys(METRICS_TOGGLE_KEYS) as MetricsSubsystem[];
    const reads = await Promise.all(
      subsystems.map(async (subsystem) => {
        const raw = await this.settingsStore.getPlainSetting(METRICS_PARENT, METRICS_TOGGLE_KEYS[subsystem]);
        const value = raw === null || raw === undefined ? METRICS_TOGGLE_DEFAULTS[subsystem] : raw === 'true';
        return [subsystem, value] as const;
      }),
    );
    return reads.reduce<MetricsTogglesDto>((acc, [subsystem, value]) => {
      acc[subsystem] = value;
      return acc;
    }, {} as MetricsTogglesDto);
  }

  async getMetricsSlowQueryThresholdSeconds(): Promise<number> {
    const raw = await this.settingsStore.getPlainSetting(METRICS_PARENT, METRICS_KEYS.slowQueryThresholdSeconds);
    if (raw === null || raw === undefined || raw === '') {
      return METRICS_SLOW_QUERY_THRESHOLD_DEFAULT_SECONDS;
    }
    const parsed = Number(raw);
    if (!Number.isFinite(parsed) || parsed < 0) {
      return METRICS_SLOW_QUERY_THRESHOLD_DEFAULT_SECONDS;
    }
    return parsed;
  }

  async setMetricsSlowQueryThresholdSeconds(value: number): Promise<void> {
    await this.settingsStore.setPlainSetting(METRICS_PARENT, METRICS_KEYS.slowQueryThresholdSeconds, String(value));
    if (this.metricsToggleInvalidator) {
      await this.metricsToggleInvalidator.refresh();
    }
  }

  async updateMetricsToggles(update: UpdateMetricsTogglesDto): Promise<MetricsTogglesDto> {
    const subsystems = Object.keys(METRICS_TOGGLE_KEYS) as MetricsSubsystem[];
    const writes = subsystems
      .filter((subsystem) => update[subsystem] !== undefined)
      .map((subsystem) =>
        this.settingsStore.setPlainSetting(
          METRICS_PARENT,
          METRICS_TOGGLE_KEYS[subsystem],
          update[subsystem] === true ? 'true' : 'false',
        ),
      );
    await Promise.all(writes);
    if (this.metricsToggleInvalidator) {
      await this.metricsToggleInvalidator.refresh();
    }
    return this.getMetricsToggles();
  }

  async getAuthRateLimitSettings(): Promise<AuthRateLimitSettingsDto> {
    return this.resolveRateLimitPolicy();
  }

  async getRateLimitPolicy(): Promise<RateLimitPolicy> {
    return this.resolveRateLimitPolicy();
  }

  async updateAuthRateLimitSettings(update: UpdateAuthRateLimitSettingsDto): Promise<AuthRateLimitSettingsDto> {
    const writes: Array<Promise<void>> = [];
    if (update.maxAttempts !== undefined) {
      writes.push(
        this.settingsStore.setPlainSetting(AUTH_PARENT, AUTH_KEYS.rateLimitMaxAttempts, String(update.maxAttempts)),
      );
    }
    if (update.windowSeconds !== undefined) {
      writes.push(
        this.settingsStore.setPlainSetting(AUTH_PARENT, AUTH_KEYS.rateLimitWindowSeconds, String(update.windowSeconds)),
      );
    }
    if (update.lockoutDurationSeconds !== undefined) {
      writes.push(
        this.settingsStore.setPlainSetting(
          AUTH_PARENT,
          AUTH_KEYS.rateLimitLockoutDurationSeconds,
          String(update.lockoutDurationSeconds),
        ),
      );
    }
    if (update.exponentialBackoff !== undefined) {
      writes.push(
        this.settingsStore.setPlainSetting(
          AUTH_PARENT,
          AUTH_KEYS.rateLimitExponentialBackoff,
          update.exponentialBackoff ? 'true' : 'false',
        ),
      );
    }
    if (update.backoffMultiplier !== undefined) {
      writes.push(
        this.settingsStore.setPlainSetting(
          AUTH_PARENT,
          AUTH_KEYS.rateLimitBackoffMultiplier,
          String(update.backoffMultiplier),
        ),
      );
    }
    await Promise.all(writes);
    return this.resolveRateLimitPolicy();
  }

  protected async resolveRateLimitPolicy(): Promise<RateLimitPolicy> {
    const [maxAttempts, windowSeconds, lockoutDurationSeconds, exponentialBackoff, backoffMultiplier] =
      await Promise.all([
        this.settingsStore.getPlainSetting(AUTH_PARENT, AUTH_KEYS.rateLimitMaxAttempts),
        this.settingsStore.getPlainSetting(AUTH_PARENT, AUTH_KEYS.rateLimitWindowSeconds),
        this.settingsStore.getPlainSetting(AUTH_PARENT, AUTH_KEYS.rateLimitLockoutDurationSeconds),
        this.settingsStore.getPlainSetting(AUTH_PARENT, AUTH_KEYS.rateLimitExponentialBackoff),
        this.settingsStore.getPlainSetting(AUTH_PARENT, AUTH_KEYS.rateLimitBackoffMultiplier),
      ]);

    return {
      maxAttempts: parsePositiveInt(maxAttempts, RATE_LIMIT_DEFAULTS.maxAttempts),
      windowSeconds: parsePositiveInt(windowSeconds, RATE_LIMIT_DEFAULTS.windowSeconds),
      lockoutDurationSeconds: parsePositiveInt(lockoutDurationSeconds, RATE_LIMIT_DEFAULTS.lockoutDurationSeconds),
      exponentialBackoff: exponentialBackoff === 'true',
      backoffMultiplier: parsePositiveFloat(backoffMultiplier, RATE_LIMIT_DEFAULTS.backoffMultiplier),
    };
  }

  async getResourceActivityVisibility(): Promise<ResourceActivityVisibility> {
    const stored = await this.settingsStore.getPlainSetting(RESOURCES_PARENT, RESOURCES_KEYS.activityVisibility);
    return (
      RESOURCE_ACTIVITY_VISIBILITY_VALUES.find((value) => value === stored) ?? RESOURCE_ACTIVITY_VISIBILITY_DEFAULT
    );
  }

  /** An unknown stored value falls back to the restrictive mode, unlike the activity setting. */
  async getResourceListVisibility(): Promise<ResourceListVisibility> {
    const stored = await this.settingsStore.getPlainSetting(RESOURCES_PARENT, RESOURCES_KEYS.listVisibility);
    return RESOURCE_LIST_VISIBILITY_VALUES.find((value) => value === stored) ?? RESOURCE_LIST_VISIBILITY_DEFAULT;
  }

  async getResourceVisibilitySettings(): Promise<ResourceVisibilitySettingsDto> {
    return {
      activityVisibility: await this.getResourceActivityVisibility(),
      listVisibility: await this.getResourceListVisibility(),
    };
  }

  async updateResourceVisibilitySettings(
    update: UpdateResourceVisibilitySettingsDto,
  ): Promise<ResourceVisibilitySettingsDto> {
    if (update.activityVisibility !== undefined) {
      await this.settingsStore.setPlainSetting(
        RESOURCES_PARENT,
        RESOURCES_KEYS.activityVisibility,
        update.activityVisibility,
      );
    }
    if (update.listVisibility !== undefined) {
      await this.settingsStore.setPlainSetting(RESOURCES_PARENT, RESOURCES_KEYS.listVisibility, update.listVisibility);
    }
    return this.getResourceVisibilitySettings();
  }

  async getMessagingRateLimitSettings(): Promise<MessagingRateLimitSettingsDto> {
    return this.resolveMessagingRateLimitPolicy();
  }

  async getMessagingRateLimitPolicy(): Promise<MessagingRateLimitPolicy> {
    return this.resolveMessagingRateLimitPolicy();
  }

  async updateMessagingRateLimitSettings(
    update: UpdateMessagingRateLimitSettingsDto,
  ): Promise<MessagingRateLimitSettingsDto> {
    const writes: Array<Promise<void>> = [];
    if (update.sendMaxPerWindow !== undefined) {
      writes.push(
        this.settingsStore.setPlainSetting(
          MESSAGING_PARENT,
          MESSAGING_KEYS.sendRateLimitMax,
          String(update.sendMaxPerWindow),
        ),
      );
    }
    if (update.sendWindowSeconds !== undefined) {
      writes.push(
        this.settingsStore.setPlainSetting(
          MESSAGING_PARENT,
          MESSAGING_KEYS.sendRateLimitWindowSeconds,
          String(update.sendWindowSeconds),
        ),
      );
    }
    if (update.contactMaxPerWindow !== undefined) {
      writes.push(
        this.settingsStore.setPlainSetting(
          MESSAGING_PARENT,
          MESSAGING_KEYS.contactRateLimitMax,
          String(update.contactMaxPerWindow),
        ),
      );
    }
    if (update.contactWindowSeconds !== undefined) {
      writes.push(
        this.settingsStore.setPlainSetting(
          MESSAGING_PARENT,
          MESSAGING_KEYS.contactRateLimitWindowSeconds,
          String(update.contactWindowSeconds),
        ),
      );
    }
    await Promise.all(writes);
    return this.resolveMessagingRateLimitPolicy();
  }

  protected async resolveMessagingRateLimitPolicy(): Promise<MessagingRateLimitPolicy> {
    const [sendMax, sendWindow, contactMax, contactWindow] = await Promise.all([
      this.settingsStore.getPlainSetting(MESSAGING_PARENT, MESSAGING_KEYS.sendRateLimitMax),
      this.settingsStore.getPlainSetting(MESSAGING_PARENT, MESSAGING_KEYS.sendRateLimitWindowSeconds),
      this.settingsStore.getPlainSetting(MESSAGING_PARENT, MESSAGING_KEYS.contactRateLimitMax),
      this.settingsStore.getPlainSetting(MESSAGING_PARENT, MESSAGING_KEYS.contactRateLimitWindowSeconds),
    ]);

    return {
      sendMaxPerWindow: parsePositiveInt(sendMax, MESSAGING_RATE_LIMIT_DEFAULTS.sendMaxPerWindow),
      sendWindowSeconds: parsePositiveInt(sendWindow, MESSAGING_RATE_LIMIT_DEFAULTS.sendWindowSeconds),
      contactMaxPerWindow: parsePositiveInt(contactMax, MESSAGING_RATE_LIMIT_DEFAULTS.contactMaxPerWindow),
      contactWindowSeconds: parsePositiveInt(contactWindow, MESSAGING_RATE_LIMIT_DEFAULTS.contactWindowSeconds),
    };
  }
}
