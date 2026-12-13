import { ApiProperty } from '@nestjs/swagger';
import { LICENSE_SERVER_ERROR_CODES, type LicenseServerErrorCode } from './license-server-errors';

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

  @ApiProperty({ type: String, nullable: true, description: 'The last error in English, for the detail and logs' })
  lastError!: string | null;

  @ApiProperty({
    enum: LICENSE_SERVER_ERROR_CODES,
    // Named, like other nullable enums: the generated client then types it `LicenseServerErrorCode | null`.
    enumName: 'LicenseServerErrorCode',
    nullable: true,
    description:
      'Why the last contact failed, for a translated message: unreachable (no answer), timeout (no answer in time), ' +
      'unauthorized (the server does not know this instance; it registers again), http-error (another error status), ' +
      'bad-answer (an answer this version does not understand), rejected-list (a key list was refused, nothing ' +
      'changed), other.',
  })
  lastErrorCode!: LicenseServerErrorCode | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  lastErrorAt!: string | null;

  @ApiProperty({ description: 'Version of the stored managed key list; 0 when no list was applied yet' })
  keyListVersion!: number;
}
