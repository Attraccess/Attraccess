import { createHash } from 'crypto';
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AppConfigType } from '../config/app.config';
import { LicenseDataDto } from './dtos/license.dto';
import { SettingsService } from '../settings/settings.service';
import { LicenseRefusalCode } from '@attraccess/application-models';
import { buildLicensoDeviceId } from '@attraccess/license-server-protocol';
import {
  ACCEPTS_TEST_LICENSES,
  acceptedLicensePublicKeys,
  readDevelopmentLicenseKeys,
  TEST_LICENSES_BUILD_WARNING,
  type LicensePublicKeys,
} from './test-licenses.gate';

export interface LicenseErrorDetails {
  /** The modules the license lacks or that are switched off. */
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
/** A key signed with the public TEST key; only development builds accept it (see test-licenses.gate.ts). */
export const DEVELOPMENT_LICENSE_KIND = 'development';
/** `development`: stored by `pnpm serve --license`, read only by development builds. */
export type LicenseKeySource = 'manual' | 'managed' | 'development';
export type LicenseKeyKind =
  typeof NON_PROFIT_LICENSE_KIND | typeof COMMERCIAL_LICENSE_KIND | typeof DEVELOPMENT_LICENSE_KIND;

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

/** What a key is by its text alone; whether it is a `development` key shows only when it is verified. */
export function licenseKeyKind(licenseKey: string): typeof NON_PROFIT_LICENSE_KIND | typeof COMMERCIAL_LICENSE_KIND {
  return licenseKey === NON_PROFIT_LICENSE_KEY ? NON_PROFIT_LICENSE_KIND : COMMERCIAL_LICENSE_KIND;
}

/** Licenso's reason for a key signed with another key; it checks the signature before the expiry and the device id. */
const BAD_SIGNATURE = 'Bad signature';
/** A TEST-signed key that fails the TEST key only on these is still a (stale) `development` key. */
const DEVELOPMENT_KEY_REASONS = new Set(['Expired', 'Device mismatch']);

/**
 * Verifies one key against the device id (see {@link resolveLicenseKeys}). Never throws: a key that cannot be verified
 * is an invalid key, so it cannot take the other keys down with it. The non-profit key grants core modules only, never
 * plugin modules.
 *
 * The production key is checked first. Only a key with a bad signature is checked again with the TEST key, and only
 * when `publicKeys` has one (development builds, see test-licenses.gate.ts); a key that is TEST-signed is of kind
 * `development` and carries the TEST check's result.
 */
export async function resolveLicenseKey(
  licenseKey: string,
  deviceId: string,
  publicKeys: LicensePublicKeys,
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

  const invalid = (reason: string, expiresAt?: string, keyKind: LicenseKeyKind = kind): ResolvedLicenseKey => ({
    id,
    kind: keyKind,
    valid: false,
    reason,
    modules: [],
    usageLimits: {},
    ...(expiresAt ? { expiresAt } : {}),
  });

  try {
    // Lazy-load ESM dependency to keep Jest/CommonJS happy in tests
    const { verifyLicense } = await import('@licenso/client');
    let licenseData = await verifyLicense(licenseKey, publicKeys.production, deviceId);
    let keyKind: LicenseKeyKind = kind;
    if (!licenseData.valid && licenseData.reason === BAD_SIGNATURE && publicKeys.development) {
      const asTestKey = await verifyLicense(licenseKey, publicKeys.development, deviceId);
      if (asTestKey.valid || DEVELOPMENT_KEY_REASONS.has(asTestKey.reason ?? '')) {
        licenseData = asTestKey;
        keyKind = DEVELOPMENT_LICENSE_KIND;
      }
    }
    const expiresAt = expiryOf(licenseData.payload?.exp);
    if (!licenseData.valid) {
      return invalid(safeReason(licenseData.reason), expiresAt, keyKind);
    }
    return {
      id,
      kind: keyKind,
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
  publicKeys: LicensePublicKeys,
  logger?: Logger,
): Promise<ResolvedLicenseKey[]> {
  // The device id matters only to Licenso keys; the community key needs no settings read.
  const needsDeviceId = licenseKeys.some((key) => licenseKeyKind(key) === COMMERCIAL_LICENSE_KIND);
  const deviceId = needsDeviceId ? buildLicensoDeviceId(await getUrl()) : '';
  return Promise.all(licenseKeys.map((key) => resolveLicenseKey(key, deviceId, publicKeys, logger)));
}

/**
 * The benefits of all valid keys together: every module any of them grants, and for each usage limit the most generous
 * value among the keys that set it. A key that does not set a limit says nothing about it (a module-only key beside a
 * paid one leaves the paid limits as they are); a key that sets it to 0 or -1 makes it unlimited. A limit no key sets
 * is absent from the result, which {@link LicenseService.verifyLicense} reads as unlimited.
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
    [...limitNames].map((name) => [
      name,
      Math.max(
        ...valid
          .filter((key) => key.usageLimits[name] !== undefined)
          .map((key) => effectiveLimit(key.usageLimits[name])),
      ),
    ]),
  );

  return {
    valid: true,
    modules: [...modules],
    usageLimits,
    isNonProfit: valid.some((key) => key.kind === NON_PROFIT_LICENSE_KIND),
  };
}

/**
 * What is in effect: the granted modules without the switched-off ones, which are listed in `disabledModules` (if any). Validity
 * and usage limits are the license's, so switching modules off never makes a license invalid.
 */
export function applyModuleSwitches(granted: LicenseDataDto, disabled: readonly string[]): LicenseDataDto {
  const off = granted.modules.filter((module) => disabled.includes(module));
  if (off.length === 0) return { ...granted };
  return { ...granted, modules: granted.modules.filter((module) => !off.includes(module)), disabledModules: off };
}

/**
 * Resolves the merged license data of the stored keys. Shared by {@link LicenseService} and the plugin pre-evaluation
 * at startup, which runs before the Nest container exists.
 */
export async function resolveLicenseData(
  licenseKeys: string[],
  getUrl: () => Promise<string | null>,
  publicKeys: LicensePublicKeys,
  logger?: Logger,
): Promise<LicenseDataDto> {
  return mergeLicenses(await resolveLicenseKeys(licenseKeys, getUrl, publicKeys, logger));
}

/** A limit of 0 or -1 means unlimited. A missing limit is not looked up here: it is no statement (see {@link mergeLicenses}), and the effective limit of a name no key sets is unlimited. */
export function effectiveLimit(limit: number | undefined): number {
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

/** How long verified key states are reused at most, so nothing the cache key does not cover can go stale for long. */
export const LICENSE_STATE_MEMO_MAX_MS = 60_000;
/** Licenso refuses a key from the second after its `exp`. */
const EXPIRY_FLIP_MS = 1_000;

/** Until when states verified at `now` stay right: the next expiry among them, capped at {@link LICENSE_STATE_MEMO_MAX_MS}. */
function memoValidUntil(states: ResolvedLicenseKey[], now: number): number {
  const flips = states
    .map((state) => (state.expiresAt ? Date.parse(state.expiresAt) + EXPIRY_FLIP_MS : NaN))
    .filter((time) => Number.isFinite(time) && time > now);
  return Math.min(now + LICENSE_STATE_MEMO_MAX_MS, ...flips);
}

/** Whether a valid TEST key counts in the license now: only such a key grants anything, so only it shows the banner. */
export function usesDevelopmentLicense(states: ResolvedLicenseKey[]): boolean {
  return states.some((state) => state.kind === DEVELOPMENT_LICENSE_KIND && state.valid);
}

/** The startup warning for an active TEST key: what it grants and until when. */
export function developmentKeyWarning(key: ResolvedLicenseKey): string {
  const limits = Object.entries(key.usageLimits)
    .map(([name, value]) => `${name} ${value}`)
    .join(', ');
  return (
    `TEST license ${key.id} is active (development build only): modules ${key.modules.join(', ') || 'none'}` +
    `${limits ? `; limits ${limits}` : ''}; expires ${key.expiresAt ?? 'never'}.`
  );
}

@Injectable()
export class LicenseService {
  private readonly logger = new Logger(LicenseService.name);
  /**
   * The last verification of the stored keys. Every guarded request asks for the license, and each key costs an Ed25519
   * verification in plain JavaScript; the stored keys rarely change. The cache key covers the keys, the device id and
   * the accepted public keys, so any change to them is seen at once.
   */
  private memo: { key: string; states: ResolvedLicenseKey[]; validUntil: number } | null = null;

  constructor(
    private readonly configService: ConfigService,
    private readonly settingsService: SettingsService,
  ) {}

  /** What is in effect: {@link getGrantedLicenseData} without the modules an administrator switched off. */
  public async getLicenseData(): Promise<LicenseDataDto> {
    const [granted, disabled] = await Promise.all([
      this.getGrantedLicenseData(),
      this.settingsService.getDisabledLicenseModules(),
    ]);
    return applyModuleSwitches(granted, disabled);
  }

  /** What the license keys grant, whatever the module switches say. */
  public async getGrantedLicenseData(): Promise<LicenseDataDto> {
    return mergeLicenses(await this.getLicenseKeyStates());
  }

  /**
   * Every stored key verified on its own: the manual keys in the order they were added, then the managed ones, then
   * (development builds only) the TEST keys of `pnpm serve --license`.
   */
  public async getLicenseKeyStates(): Promise<ResolvedLicenseKey[]> {
    const [manual, managed, development] = await Promise.all([
      this.settingsService.getLicenseKeys(),
      this.settingsService.getManagedLicenseKeyState(),
      readDevelopmentLicenseKeys(() => this.settingsService.getDevelopmentLicenseKeys()),
    ]);
    const managedKeys = managed?.keys ?? [];
    const states = await this.resolveStoredKeys([...manual, ...managedKeys.map((entry) => entry.key), ...development]);
    return states.map((state, index) => {
      if (index < manual.length) return { ...state, source: 'manual' as const };
      const managedIndex = index - manual.length;
      if (managedIndex < managedKeys.length) {
        return { ...state, source: 'managed' as const, licenseId: managedKeys[managedIndex].lid };
      }
      return { ...state, source: 'development' as const };
    });
  }

  /**
   * Whether the license in effect includes a valid TEST key (the public `developmentLicense` flag of `/info`, shown to
   * everyone as a banner). Always `false` in builds that do not accept TEST keys.
   */
  public async usesDevelopmentLicense(): Promise<boolean> {
    if (!ACCEPTS_TEST_LICENSES) return false;
    return usesDevelopmentLicense(await this.getLicenseKeyStates());
  }

  /** What `licenseKeys` would grant if they were stored, together with `url` when it is about to change. */
  public async resolveKeys(licenseKeys: string[], url: string | null = null): Promise<ResolvedLicenseKey[]> {
    const getUrl = async () => url ?? (await this.settingsService.getUrl());
    return resolveLicenseKeys(licenseKeys, getUrl, this.publicKeys(), this.logger);
  }

  /** {@link resolveKeys} for the stored keys, reused while nothing it depends on changed (see {@link memo}). */
  private async resolveStoredKeys(licenseKeys: string[]): Promise<ResolvedLicenseKey[]> {
    const publicKeys = this.publicKeys();
    const url = await this.settingsService.getUrl();
    const deviceId = buildLicensoDeviceId(url);
    const key = createHash('sha256')
      .update(JSON.stringify([publicKeys.production, publicKeys.development ?? null, deviceId, licenseKeys]))
      .digest('hex');
    const memo = this.memo;
    if (memo && memo.key === key && Date.now() < memo.validUntil) return memo.states.map((state) => ({ ...state }));
    const states = await resolveLicenseKeys(licenseKeys, async () => url, publicKeys, this.logger);
    this.memo = { key, states, validUntil: memoValidUntil(states, Date.now()) };
    return states.map((state) => ({ ...state }));
  }

  private publicKeys(): LicensePublicKeys {
    const appConfig = this.configService.get<AppConfigType>('app');
    if (!appConfig) {
      throw new LicenseError('Application configuration not loaded');
    }
    return acceptedLicensePublicKeys(appConfig);
  }

  /**
   * The startup check: with keys stored, at least one must be valid. A bad key next to a valid one is only a warning,
   * and without any key the API starts unlicensed.
   */
  public async verifyStoredKeysAtStartup(): Promise<void> {
    if (ACCEPTS_TEST_LICENSES) this.logger.warn(TEST_LICENSES_BUILD_WARNING);
    const states = await this.getLicenseKeyStates();
    for (const key of states) {
      if (key.kind === DEVELOPMENT_LICENSE_KIND && key.valid) this.logger.warn(developmentKeyWarning(key));
    }
    if (states.length === 0) {
      this.logger.warn('No license key configured yet. Skipping initial license validation.');
      return;
    }
    for (const key of states) {
      if (!key.valid) {
        this.logger.warn(
          `License key ${key.id} is not valid (${key.reason}) and grants nothing.` +
            (key.source === 'development'
              ? ' It is the TEST key of `pnpm serve --license`: rerun with --license=<…> for a new one, or remove it' +
                ' with `pnpm dev:license --license=none`.'
              : ''),
        );
      }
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
      const notGranted = missingModules.filter((module) => !licenseData.disabledModules?.includes(module));
      if (notGranted.length === 0) {
        throw new LicenseError(
          `Trying to use module(s) that are switched off: ${missingModules.join(', ')}`,
          LicenseRefusalCode.ModuleDisabled,
          { modules: missingModules },
        );
      }
      throw new LicenseError(
        `Trying to use module(s) that are not included in the license: ${notGranted.join(', ')}`,
        LicenseRefusalCode.ModuleMissing,
        { modules: notGranted },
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
