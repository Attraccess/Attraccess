import { PickType } from '@nestjs/swagger';
import { LicenseServerStatusDto } from './license-server-status.dto';

/** What the first-time setup may show without a sign-in. Nothing else of the status belongs here. */
export class LicenseServerSetupStatusDto extends PickType(LicenseServerStatusDto, [
  'enabled',
  'instanceId',
  'connection',
] as const) {}
