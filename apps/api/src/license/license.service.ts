import { createHash } from 'crypto';
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AppConfigType } from '../config/app.config';
import { LicenseDataDto } from './dtos/license.dto';
import { SettingsService } from '../settings/settings.service';
import { LicenseRefusalCode } from '@attraccess/application-models';
import { buildLicensoDeviceId } from '@attraccess/license-server-protocol';

export interface LicenseErrorDetails {
  /** The modules the license lacks ({@link LicenseRefusalCode.ModuleMissing}). */
  modules?: string[];
  /** The names of the reached usage limits ({@link LicenseRefusalCode.UsageLimitReached}). */
  usageLimits?: string[];
}

/**
 * A license refusal. `reason` is free text for logs and plugins (`PluginLicenseError.reason`) and must stay as it is;
 * `code` and the details are what HTTP responses carry (see `LicenseRefusedException`).
 */
export class LicenseError extends Error {
  public reason: string;
  public readonly code: LicenseRefusalCode;
  public readonly modules?: string[];
  public readonly usageLimits?: string[];

  constructor(
    reason: string,
    code: LicenseRefusalCode = LicenseRefusalCode.NotValid,
    details: LicenseErrorDetails = {},
  ) {
    super(`LICENSE_ERROR: ${reason}`);
    this.reason = reason;
    this.code = code;
    if (details.modules) this.modules = details.modules;
    if (details.usageLimits) this.usageLimits = details.usageLimits;
    this.name = 'LicenseError';
  }
}

/** The refusal of merged license data that is not valid: no key stored, or none of the stored keys is valid. */
function invalidLicenseError(reason: string | undefined): LicenseError {
  const code =
    reason === LICENSE_KEY_NOT_CONFIGURED ? LicenseRefusalCode.KeyNotConfigured : LicenseRefusalCode.NotValid;
  return new LicenseError(reason ?? LICENSE_VERIFICATION_FAILED, code);
}

export enum LicenseUsageLimitType {
  RESOURCES = 'resources',
  USERS = 'users',
}
export enum LicenseModuleType {
  ATTRACTAP = 'attractap',
  SSO = 'sso',
  BILLING = 'billing',
  MAINTENANCE = 'maintenance',
  /** The Sparkplug B live feed for SCADA systems. */
  SCADA = 'scada',
}

/** Modules are free-form keys: core modules ({@link LicenseModuleType}) and modules of plugins (e.g. `wago`). */
export interface LicenseRequirements {
  modules?: string[];
  usageLimits?: { [key: string]: number | undefined };
}

export const NON_PROFIT_LICENSE_KEY =
  'I AM USING THIS SOFTWARE ONLY FOR NON-PROFIT AND COMPLY TO ALL TERMS OF THE LICENSE.md at https://github.com/Attraccess/Attraccess/blob/main/LICENSE.md';

export const NON_PROFIT_LICENSE_KIND = 'nonProfit';
export const COMMERCIAL_LICENSE_KIND = 'commercial';
export type LicenseKeySource = 'manual' | 'managed';
export type LicenseKeyKind = typeof NON_PROFIT_LICENSE_KIND | typeof COMMERCIAL_LICENSE_KIND;

export const LICENSE_VERIFICATION_FAILED = 'LICENSE_VERIFICATION_FAILED';
export const LICENSE_KEY_NOT_CONFIGURED = 'LICENSE_KEY_NOT_CONFIGURED';

/** What one stored key grants on its own. An invalid key grants nothing. Never carries the key itself. */
export interface ResolvedLicenseKey {
  id: string;
  /** Where the key comes from; set for stored keys, unset for a key that is only being checked. */
  source?: LicenseKeySource;
  /** The license server's id of the license behind a managed key. */
  licenseId?: string;
  kind: LicenseKeyKind;
  valid: boolean;
  reason?: string;
  modules: string[];
  usageLimits: Record<string, number>;
  expiresAt?: string;
}

/** Non-secret identifier of a stored key: a fingerprint of a long random token, not a password hash. */
export function licenseKeyId(licenseKey: string): string {
  return createHash('sha256').update(licenseKey).digest('hex').slice(0, 12);
}

export function licenseKeyKind(licenseKey: string): LicenseKeyKind {
  return licenseKey === NON_PROFIT_LICENSE_KEY ? NON_PROFIT_LICENSE_KIND : COMMERCIAL_LICENSE_KIND;
}

/**
 * Verifies one key against the device id (see {@link resolveLicenseKeys}). Never throws: a key that cannot be verified
 * is an invalid key, so it cannot take the other keys down with it. The non-profit key grants core modules only, never
 * plugin modules.
 */
export async function resolveLicenseKey(
  licenseKey: string,
  deviceId: string,
  licensoPublicKey: string,
  logger?: Logger,
): Promise<ResolvedLicenseKey> {
  const id = licenseKeyId(licenseKey);
  const kind = licenseKeyKind(licenseKey);

  if (kind === NON_PROFIT_LICENSE_KIND) {
    return {
      id,
      kind,
      valid: true,
      modules: Object.values(LicenseModuleType),
      usageLimits: Object.fromEntries(Object.values(LicenseUsageLimitType).map((usageLimit) => [usageLimit, Infinity])),
    };
  }

  const invalid = (reason: string, expiresAt?: string): ResolvedLicenseKey => ({
    id,
    kind,
    valid: false,
    reason,
    modules: [],
    usageLimits: {},
    ...(expiresAt ? { expiresAt } : {}),
  });

  try {
    // Lazy-load ESM dependency to keep Jest/CommonJS happy in tests
    const { verifyLicense } = await import('@licenso/client');
    const licenseData = await verifyLicense(licenseKey, licensoPublicKey, deviceId);
    const expiresAt = expiryOf(licenseData.payload?.exp);
    if (!licenseData.valid) {
      return invalid(safeReason(licenseData.reason), expiresAt);
    }
    return {
      id,
      kind,
      valid: true,
      modules: Object.entries(licenseData.payload.cfg.modules)
        .filter(([, value]) => value === true)
        .map(([key]) => key),
      usageLimits: licenseData.payload.cfg.usageLimits ?? {},
      ...(expiresAt ? { expiresAt } : {}),
    };
  } catch (error) {
    // Only the error's type: its message may quote parts of the key.
    logger?.error(`License key ${id} could not be verified (${(error as Error)?.name ?? 'unknown error'})`);
    return invalid(LICENSE_VERIFICATION_FAILED);
  }
}

/** Verifies each key on its own. The application URL (the Licenso device id) is read once for all of them. */
export async function resolveLicenseKeys(
  licenseKeys: string[],
  getUrl: () => Promise<string | null>,
  licensoPublicKey: string,
  logger?: Logger,
): Promise<ResolvedLicenseKey[]> {
  // The device id matters only to Licenso keys; the community key needs no settings read.
  const needsDeviceId = licenseKeys.some((key) => licenseKeyKind(key) === COMMERCIAL_LICENSE_KIND);
  const deviceId = needsDeviceId ? buildLicensoDeviceId(await getUrl()) : '';
  return Promise.all(licenseKeys.map((key) => resolveLicenseKey(key, deviceId, licensoPublicKey, logger)));
}

/**
 * The benefits of all valid keys together: every module any of them grants, and for each usage limit the most generous
 * value, where a key that does not set a limit (or sets 0) makes it unlimited.
 */
export function mergeLicenses(keys: ResolvedLicenseKey[]): LicenseDataDto {
  const valid = keys.filter((key) => key.valid);
  if (valid.length === 0) {
    return {
      valid: false,
      reason: keys.length === 0 ? LICENSE_KEY_NOT_CONFIGURED : keys[0].reason,
      modules: [],
      usageLimits: {},
      isNonProfit: false,
    };
  }

  const modules = new Set(valid.flatMap((key) => key.modules));
  if (process.env.BALENA_DEVICE_UUID) {
    modules.add('balena');
  }

  const limitNames = new Set(valid.flatMap((key) => Object.keys(key.usageLimits)));
  const usageLimits = Object.fromEntries(
    [...limitNames].map((name) => [name, Math.max(...valid.map((key) => effectiveLimit(key.usageLimits[name])))]),
  );

  return {
    valid: true,
    modules: [...modules],
    usageLimits,
    isNonProfit: valid.some((key) => key.kind === NON_PROFIT_LICENSE_KIND),
  };
}

/**
 * Resolves the merged license data of the stored keys. Shared by {@link LicenseService} and the plugin pre-evaluation
 * at startup, which runs before the Nest container exists.
 */
export async function resolveLicenseData(
  licenseKeys: string[],
  getUrl: () => Promise<string | null>,
  licensoPublicKey: string,
  logger?: Logger,
): Promise<LicenseDataDto> {
  return mergeLicenses(await resolveLicenseKeys(licenseKeys, getUrl, licensoPublicKey, logger));
}

/** A missing limit, 0 and -1 all mean unlimited. */
function effectiveLimit(limit: number | undefined): number {
  return !limit || limit === -1 ? Infinity : limit;
}

/** The verifier's short reasons (`Expired`, `Bad signature`); anything else may quote the decoded key. */
function safeReason(reason: string | undefined): string {
  return reason && /^[A-Za-z][A-Za-z _-]{0,63}$/.test(reason) ? reason : LICENSE_VERIFICATION_FAILED;
}

function expiryOf(seconds: unknown): string | undefined {
  if (typeof seconds !== 'number') return undefined;
  const date = new Date(seconds * 1000);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

@Injectable()
export class LicenseService {
  private readonly logger = new Logger(LicenseService.name);
  constructor(
    private readonly configService: ConfigService,
    private readonly settingsService: SettingsService,
  ) {}

  public async getLicenseData(): Promise<LicenseDataDto> {
    return mergeLicenses(await this.getLicenseKeyStates());
  }

  /** Every stored key verified on its own: the manual keys in the order they were added, then the managed ones. */
  public async getLicenseKeyStates(): Promise<ResolvedLicenseKey[]> {
    const [manual, managed] = await Promise.all([
      this.settingsService.getLicenseKeys(),
      this.settingsService.getManagedLicenseKeyState(),
    ]);
    const managedKeys = managed?.keys ?? [];
    const states = await this.resolveKeys([...manual, ...managedKeys.map((entry) => entry.key)]);
    return states.map((state, index) =>
      index < manual.length
        ? { ...state, source: 'manual' as const }
        : { ...state, source: 'managed' as const, licenseId: managedKeys[index - manual.length].lid },
    );
  }

  /** What `licenseKeys` would grant if they were stored. */
  public async resolveKeys(licenseKeys: string[]): Promise<ResolvedLicenseKey[]> {
    const appConfig = this.configService.get<AppConfigType>('app');
    if (!appConfig) {
      throw new LicenseError('Application configuration not loaded');
    }

    return resolveLicenseKeys(
      licenseKeys,
      () => this.settingsService.getUrl(),
      appConfig.LICENSO_PUBLIC_KEY,
      this.logger,
    );
  }

  /**
   * The startup check: with keys stored, at least one must be valid. A bad key next to a valid one is only a warning,
   * and without any key the API starts unlicensed.
   */
  public async verifyStoredKeysAtStartup(): Promise<void> {
    const states = await this.getLicenseKeyStates();
    if (states.length === 0) {
      this.logger.warn('No license key configured yet. Skipping initial license validation.');
      return;
    }
    for (const key of states) {
      if (!key.valid) this.logger.warn(`License key ${key.id} is not valid (${key.reason}) and grants nothing.`);
    }
    const merged = mergeLicenses(states);
    if (!merged.valid) {
      throw invalidLicenseError(merged.reason);
    }
  }

  public async verifyLicense(requirements?: LicenseRequirements): Promise<LicenseDataDto> {
    const licenseData = await this.getLicenseData();

    if (!licenseData.valid) {
      throw invalidLicenseError(licenseData.reason);
    }

    if (!requirements) {
      return licenseData;
    }

    const missingModules = (requirements.modules ?? []).filter((module) => !licenseData.modules.includes(module));

    if (missingModules.length > 0) {
      throw new LicenseError(
        `Trying to use module(s) that are not included in the license: ${missingModules.join(', ')}`,
        LicenseRefusalCode.ModuleMissing,
        { modules: missingModules },
      );
    }

    const currentUsages = requirements.usageLimits ?? {};
    const reachedUsageLimits = Object.entries(currentUsages).filter(([module, currentUsage]) => {
      const limit = licenseData.usageLimits[module] || -1;
      if (limit === -1) {
        return false;
      }
      return (currentUsage ?? 0) >= limit;
    });

    if (reachedUsageLimits.length > 0) {
      const limits = reachedUsageLimits.map(([module]) => module);
      throw new LicenseError(
        `Trying to use more than the allowed amount of ${limits.join(', ')}`,
        LicenseRefusalCode.UsageLimitReached,
        { usageLimits: limits },
      );
    }

    return licenseData;
  }
}
