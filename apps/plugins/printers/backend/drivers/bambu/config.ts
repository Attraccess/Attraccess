// Reads the address and the credentials of one printer out of the driver configuration.
import type { DriverConfig } from '../contract';

export interface BambuConfig {
  host: string;
  serial: string;
  accessCode: string;
  mqttPort: number;
  ftpPort: number;
  cameraPort: number;
  pinnedCertificate: string | null;
}

const port = (value: string | undefined, fallback: number): number => {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 && parsed < 65536 ? parsed : fallback;
};

export function bambuConfig(config: DriverConfig): BambuConfig {
  return {
    host: config.host.trim(),
    // It becomes part of a topic: nothing that would change which topic.
    serial: (config.options['serial'] ?? '').trim().replace(/[^A-Za-z0-9_-]/g, ''),
    accessCode: config.secrets['accessCode'] ?? '',
    mqttPort: config.port ?? 8883,
    ftpPort: port(config.options['ftpPort'], 990),
    cameraPort: port(config.options['cameraPort'], 6000),
    pinnedCertificate: config.pinnedCertificate,
  };
}
