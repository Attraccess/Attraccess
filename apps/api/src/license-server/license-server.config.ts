import { ConfigService } from '@nestjs/config';
import type { AppConfigType } from '../config/app.config';
import { serverSettings } from '../settings/server-settings';

export interface LicenseServerSettings {
  /** False: nothing in this module makes a request. */
  enabled: boolean;
  telemetryEnabled: boolean;
  url: string;
}

/**
 * Whether this installation may contact the license server (Settings → General) and where it is (`LICENSE_SERVER_URL`).
 * While nobody has decided, in the first-time setup of a new installation, it counts as off.
 */
export function licenseServerSettings(config: ConfigService): LicenseServerSettings {
  const app = config.get<AppConfigType>('app');
  const { licenseServerEnabled, telemetryEnabled } = serverSettings();
  const enabled = licenseServerEnabled === true && !!app?.LICENSE_SERVER_URL;
  return {
    enabled,
    // Telemetry travels over the license server connection: without it there is nothing to send.
    telemetryEnabled: enabled && telemetryEnabled === true,
    url: app?.LICENSE_SERVER_URL ?? '',
  };
}
