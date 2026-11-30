import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AppConfigType } from '../config/app.config';
import { LicenseDataDto } from './dtos/license.dto';
import { SettingsService } from '../settings/settings.service';

export class LicenseError extends Error {
  public reason: string;

  constructor(reason: string) {
    super(`LICENSE_ERROR: ${reason}`);
    this.reason = reason;
    this.name = 'LicenseError';
  }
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

/**
 * Resolves the license data for a key. Shared by {@link LicenseService} and the plugin pre-evaluation at startup,
 * which runs before the Nest container exists. The non-profit key grants core modules only, never plugin modules.
 */
export async function resolveLicenseData(
  licenseKey: string | null,
  getUrl: () => Promise<string | null>,
  licensoPublicKey: string,
  logger?: Logger,
): Promise<LicenseDataDto> {
  if (!licenseKey) {
    return {
      valid: false,
      reason: 'LICENSE_KEY_NOT_CONFIGURED',
      modules: [],
      usageLimits: {},
      isNonProfit: false,
    };
  }

  let response: LicenseDataDto;

  if (licenseKey === NON_PROFIT_LICENSE_KEY) {
    response = {
      valid: true,
      modules: Object.values(LicenseModuleType),
      usageLimits: Object.fromEntries(Object.values(LicenseUsageLimitType).map((usageLimit) => [usageLimit, Infinity])),
      isNonProfit: true,
    };
  } else {
    // Lazy-load ESM dependency to keep Jest/CommonJS happy in tests
    try {
      const { verifyLicense } = await import('@licenso/client');
      const url = await getUrl();
      const licensoDeviceId = buildLicensoDeviceId(url ?? null);
      const licenseData = await verifyLicense(licenseKey, licensoPublicKey, licensoDeviceId);

      response = {
        valid: licenseData.valid,
        reason: licenseData.reason,
        modules: Object.entries(licenseData.payload.cfg.modules)
          .filter(([, value]) => value === true)
          .map(([key]) => key),
        usageLimits: licenseData.payload.cfg.usageLimits ?? {},
        isNonProfit: false,
      };
    } catch (error) {
      logger?.error(error);
      throw new LicenseError(
        'Failed to verify license, did you provide a valid license key? Maybe there is a typo? Check your brackets ;)',
      );
    }
  }

  if (process.env.BALENA_DEVICE_UUID) {
    response.modules.push('balena');
  }

  return response;
}

function buildLicensoDeviceId(source?: string | null): string {
  if (!source) {
    return 'unknown';
  }
  return source.replace('https://', '').replace('http://', '');
}

@Injectable()
export class LicenseService {
  private readonly logger = new Logger(LicenseService.name);
  constructor(
    private readonly configService: ConfigService,
    private readonly settingsService: SettingsService,
  ) {}

  public async getLicenseData(): Promise<LicenseDataDto> {
    const appConfig = this.configService.get<AppConfigType>('app');
    if (!appConfig) {
      throw new LicenseError('Application configuration not loaded');
    }

    const licenseKey = await this.settingsService.getLicenseKey();
    return resolveLicenseData(
      licenseKey,
      () => this.settingsService.getUrl(),
      appConfig.LICENSO_PUBLIC_KEY,
      this.logger,
    );
  }

  public async verifyLicense(requirements?: LicenseRequirements): Promise<LicenseDataDto> {
    const licenseData = await this.getLicenseData();

    if (!licenseData.valid) {
      throw new LicenseError(licenseData.reason);
    }

    if (!requirements) {
      return licenseData;
    }

    const missingModules = (requirements.modules ?? []).filter((module) => !licenseData.modules.includes(module));

    if (missingModules.length > 0) {
      throw new LicenseError(
        `Trying to use module(s) that are not included in the license: ${missingModules.join(', ')}`,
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
      throw new LicenseError(
        `Trying to use more than the allowed amount of ${reachedUsageLimits.map(([module]) => module).join(', ')}`,
      );
    }

    return licenseData;
  }
}
