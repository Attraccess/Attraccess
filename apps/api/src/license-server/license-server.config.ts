import { ConfigService } from '@nestjs/config';
import type { AppConfigType } from '../config/app.config';

export interface LicenseServerSettings {
  /** False: nothing in this module makes a request or runs a timer. */
  enabled: boolean;
  telemetryEnabled: boolean;
  url: string;
}

/** The license server settings of the application configuration. */
export function licenseServerSettings(config: ConfigService): LicenseServerSettings {
  const app = config.get<AppConfigType>('app');
  const enabled = app?.LICENSE_SERVER_ENABLED ?? false;
  return {
    enabled,
    // Telemetry travels over the license server connection: without it there is nothing to send.
    telemetryEnabled: enabled && (app?.TELEMETRY_ENABLED ?? false),
    url: (app?.LICENSE_SERVER_URL ?? 'https://license.attraccess.org').replace(/\/+$/, ''),
  };
}
