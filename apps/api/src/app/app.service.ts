import { Injectable, Logger } from '@nestjs/common';
import { BalenaSDK, getSdk as getBalenaSDK } from 'balena-sdk';
import { COMPANION_PLATFORMS } from '../companion/companion.types';
import { LicenseService } from '../license/license.service';

/** `/info` is a liveness probe: the license lookup behind its flag may not hold it up for longer than this. */
export const DEVELOPMENT_LICENSE_LOOKUP_TIMEOUT_MS = 2_000;

/** While the development-license lookup keeps failing, it is logged at most this often. */
export const DEVELOPMENT_LICENSE_WARNING_INTERVAL_MS = 60_000;

export interface ApiInfo {
  name: string;
  status: string;
  /** A valid TEST key counts in the license (development builds only); every page then shows a banner. */
  developmentLicense: boolean;
  /** What a Companion app may run on: one that is missing here must not register, this server would take it for a PC. */
  companionPlatforms: readonly string[];
}

@Injectable()
export class AppService {
  private readonly logger = new Logger(AppService.name);
  private lastDevelopmentLicenseWarningAt = Number.NEGATIVE_INFINITY;
  private readonly balenaSDK: BalenaSDK | null = null;
  private readonly balenaDeviceId: string | null = null;

  public constructor(private readonly licenseService: LicenseService) {
    const balenaApiToken = process.env.MY_BALENA_API_TOKEN;
    this.balenaDeviceId = process.env.BALENA_DEVICE_UUID;

    if (balenaApiToken) {
      this.balenaSDK = getBalenaSDK();
      this.balenaSDK.auth.loginWithToken(balenaApiToken);
    }
  }

  private ensureBalena(sdk: BalenaSDK | null): { sdk: BalenaSDK; deviceId: string } {
    if (!sdk) {
      throw new Error('Balena SDK not available, did you set the MY_BALENA_API_TOKEN environment variable?');
    }

    if (!this.balenaDeviceId) {
      throw new Error('Balena device ID not available, did you set the BALENA_DEVICE_UUID environment variable?');
    }

    return { sdk, deviceId: this.balenaDeviceId };
  }

  public async getInfo(): Promise<ApiInfo> {
    return {
      name: 'Attraccess API',
      status: 'ok',
      developmentLicense: await this.developmentLicense(),
      companionPlatforms: COMPANION_PLATFORMS,
    };
  }

  /** Never fails and never waits long: on any error or delay the flag is `false` and `/info` still answers. */
  private async developmentLicense(): Promise<boolean> {
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('timed out')), DEVELOPMENT_LICENSE_LOOKUP_TIMEOUT_MS);
    });
    try {
      return await Promise.race([this.licenseService.usesDevelopmentLicense(), timeout]);
    } catch (error) {
      // `/info` is polled by every open tab and by probes: one line a minute is enough while the lookup keeps failing.
      const now = Date.now();
      if (now - this.lastDevelopmentLicenseWarningAt >= DEVELOPMENT_LICENSE_WARNING_INTERVAL_MS) {
        this.lastDevelopmentLicenseWarningAt = now;
        this.logger.warn(
          `Could not tell whether a development license is in use (${(error as Error)?.name ?? 'unknown error'}: ${(error as Error)?.message})`,
        );
      }
      return false;
    } finally {
      clearTimeout(timer);
    }
  }

  public async balenaRebootHost(): Promise<void> {
    const { sdk, deviceId } = this.ensureBalena(this.balenaSDK);

    await sdk.models.device.reboot(deviceId);
  }

  public async balenaShutdownHost(): Promise<void> {
    const { sdk, deviceId } = this.ensureBalena(this.balenaSDK);

    await sdk.models.device.shutdown(deviceId, { force: false });
  }
}
