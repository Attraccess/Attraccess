import { ApiProperty, ApiSchema } from '@nestjs/swagger';
import {
  CAMERA_ACCESS,
  type CameraAccess,
  type CompanionDeviceRecord,
  type CompanionDeviceResource,
} from '@attraccess/application-models';
import { CompanionPinPhotoSettingsDto } from '../pin/pin.dto';

export class CompanionDeviceResourceDto {
  @ApiProperty({ description: 'The ID of the resource' })
  id!: number;

  @ApiProperty({ description: 'The name of the resource' })
  name!: string;
}

/** Keeps the published schema name of the entity this DTO replaced, so the generated client is unchanged. */
@ApiSchema({ name: 'CompanionDevice' })
export class CompanionDeviceDto {
  @ApiProperty({ description: 'The ID of the companion device' })
  id!: number;

  @ApiProperty({ description: 'The display name of the companion device' })
  name!: string;

  @ApiProperty({ description: 'Resources this device controls', type: () => CompanionDeviceResourceDto, isArray: true })
  resources!: CompanionDeviceResource[];

  @ApiProperty({ description: 'Whether this device is currently locked (persisted so a restart re-locks)' })
  locked!: boolean;

  @ApiProperty({
    description: 'Seconds without input after which the lock screen of the PC signs a person out',
    type: 'integer',
  })
  autoLogoffSeconds!: number;

  @ApiProperty({ description: 'Last time this device connected' })
  lastConnection!: Date;

  @ApiProperty({ description: 'First time this device connected' })
  firstConnection!: Date;

  @ApiProperty({ description: 'App version reported by this device on last connect', nullable: true })
  appVersion!: string | null;

  @ApiProperty({
    description: 'What the device runs on, for example win32 or ipados; null until the device reported it',
    type: String,
    nullable: true,
  })
  platform!: string | null;

  @ApiProperty({
    description: 'iPads: whether the app could lock the iPad when it last tried; null until it said so',
    type: Boolean,
    nullable: true,
  })
  canLock!: boolean | null;

  @ApiProperty({
    description: 'iPads: whether they take photos after a wrong PIN; null until somebody chose',
    type: Boolean,
    nullable: true,
  })
  pinPhotos!: boolean | null;

  @ApiProperty({
    description: 'iPads: whether the app may use the camera; null until it said so',
    enum: CAMERA_ACCESS,
    nullable: true,
  })
  cameraAccess!: CameraAccess | null;
}

@ApiSchema({ name: 'CompanionDeviceDetailDto' })
export class CompanionDeviceDetailDto extends CompanionDeviceDto {
  @ApiProperty({ description: 'Whether the device currently has an open connection' })
  connected!: boolean;

  @ApiProperty({
    description: 'iPads: what decides whether they take photos after a wrong PIN; null for PCs',
    type: () => CompanionPinPhotoSettingsDto,
    nullable: true,
  })
  pinPhotoSettings!: CompanionPinPhotoSettingsDto | null;
}

/** Explicit mapping: the token hash never leaves the service. */
export function toCompanionDeviceDto(device: CompanionDeviceRecord): CompanionDeviceDto {
  return {
    id: device.id,
    name: device.name,
    resources: device.resources,
    locked: device.locked,
    autoLogoffSeconds: device.autoLogoffSeconds,
    lastConnection: device.lastConnection,
    firstConnection: device.firstConnection,
    appVersion: device.appVersion,
    platform: device.platform,
    canLock: device.canLock,
    pinPhotos: device.pinPhotos,
    cameraAccess: device.cameraAccess,
  };
}
