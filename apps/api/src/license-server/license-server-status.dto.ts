import { ApiProperty } from '@nestjs/swagger';

export const LICENSE_SERVER_CONNECTIONS = ['disabled', 'registering', 'connected-live', 'idle', 'unreachable'] as const;
export type LicenseServerConnectionStatus = (typeof LICENSE_SERVER_CONNECTIONS)[number];

export class LicenseServerStatusDto {
  @ApiProperty({ description: 'LICENSE_SERVER_ENABLED. False: this instance makes no request to the license server.' })
  enabled!: boolean;

  @ApiProperty({
    description: 'Whether the daily telemetry report is sent (TELEMETRY_ENABLED, and the license server on).',
  })
  telemetryEnabled!: boolean;

  @ApiProperty({ example: 'https://license.attraccess.org' })
  serverUrl!: string;

  @ApiProperty({ type: String, nullable: true, description: 'The id the license server gave this instance' })
  instanceId!: string | null;

  @ApiProperty({ enum: LICENSE_SERVER_CONNECTIONS })
  connection!: LicenseServerConnectionStatus;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  lastSyncAt!: string | null;

  @ApiProperty({ type: String, nullable: true })
  lastError!: string | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  lastErrorAt!: string | null;

  @ApiProperty({ description: 'Version of the applied key list; 0 when no list was applied yet' })
  keyListVersion!: number;
}
