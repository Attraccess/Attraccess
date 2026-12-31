import { ApiProperty } from '@nestjs/swagger';
import { IsBoolean, IsIn, IsInt, IsNotEmpty, IsNumber, IsOptional, IsString, MaxLength } from 'class-validator';
import { CAMERA_ACCESS, type CameraAccess } from '@attraccess/application-models';
import { CompanionPinPhotoSettingsDto } from './pin/pin.dto';
import type { CompanionConnection } from './companion-connection-limits';

// ─── Client → Server DTOs ────────────────────────────────────────────────────

/** What the app may run on. `GET /api/info` lists them, so that an app can tell an older server before it registers. */
export const COMPANION_PLATFORMS = ['linux', 'darwin', 'win32', 'ipados'] as const;

export class CompanionRegisterDto {
  @ApiProperty({ description: 'OS platform; an iPad has to send ipados', enum: COMPANION_PLATFORMS, required: false })
  @IsOptional()
  @IsIn(COMPANION_PLATFORMS)
  platform?: string;
}

export class CompanionAuthenticateDto {
  @ApiProperty({ description: 'Stored device ID (a new PC sends COMPANION_REGISTER instead)', required: false })
  @IsOptional()
  @IsInt()
  id?: number;

  @ApiProperty({ description: 'Stored device token (a new PC sends COMPANION_REGISTER instead)', required: false })
  @IsOptional()
  @IsString()
  @MaxLength(128)
  token?: string;

  @ApiProperty({ description: 'OS platform (e.g. linux, darwin, win32, ipados)', required: false })
  @IsOptional()
  @IsIn(COMPANION_PLATFORMS)
  platform?: string;

  @ApiProperty({ description: 'CPU architecture (e.g. x64, arm64)', required: false })
  @IsOptional()
  @IsString()
  @MaxLength(32)
  arch?: string;

  @ApiProperty({ description: 'Companion app version', required: false })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  appVersion?: string;

  @ApiProperty({
    description: 'File extension of the update package the client can install (e.g. .zip on macOS)',
    required: false,
  })
  @IsOptional()
  @IsString()
  @MaxLength(16)
  updateExtension?: string;

  @ApiProperty({ description: 'iPads: whether the app could lock the iPad when it last tried', required: false })
  @IsOptional()
  @IsBoolean()
  canLock?: boolean;

  @ApiProperty({ description: 'iPads: whether the app may use the camera', enum: CAMERA_ACCESS, required: false })
  @IsOptional()
  @IsIn(CAMERA_ACCESS)
  cameraAccess?: CameraAccess;
}

export class CompanionCommandResultDto {
  @ApiProperty({ description: 'The commandId of the lock, unlock or sign-in answer this is about' })
  @IsString()
  @MaxLength(64)
  commandId!: string;

  @ApiProperty({
    description: 'What the iPad is now, or that it could not do it',
    enum: ['locked', 'unlocked', 'refused'],
  })
  @IsIn(['locked', 'unlocked', 'refused'])
  result!: 'locked' | 'unlocked' | 'refused';

  @ApiProperty({
    description:
      'Why it was refused: iPadOS does not let the app lock the iPad, or an administrator opened the iPad with the PIN',
    enum: ['not_permitted', 'override'],
    required: false,
  })
  @IsOptional()
  @IsIn(['not_permitted', 'override'])
  reason?: 'not_permitted' | 'override';
}

// ─── Server → Client DTOs ────────────────────────────────────────────────────

export class CompanionResourceDto {
  @ApiProperty({ description: 'Resource ID' })
  id!: number;

  @ApiProperty({ description: 'Resource display name' })
  name!: string;
}

export class CompanionRegisterResponseDto {
  @ApiProperty({ description: 'Assigned device ID — persist in OS keychain' })
  id!: number;

  @ApiProperty({ description: 'Device token — persist in OS keychain' })
  token!: string;

  @ApiProperty({ description: 'iPads only: what decides about photos after a wrong PIN', required: false })
  pinPhotos?: CompanionPinPhotoSettingsDto;
}

export class CompanionAuthenticatedDto {
  @ApiProperty({ description: 'Device ID' })
  deviceId!: number;

  @ApiProperty({ description: 'Admin-assigned device display name' })
  name!: string;

  @ApiProperty({ description: 'Resources this device controls', type: [CompanionResourceDto] })
  resources!: CompanionResourceDto[];

  @ApiProperty({ description: 'Whether the device should be locked right now (persisted across restarts)' })
  locked!: boolean;

  @ApiProperty({
    description:
      'Seconds without input after which the lock screen signs a person out. Older servers do not send it: 30',
    type: 'integer',
    required: false,
  })
  autoLogoffSeconds?: number;

  @ApiProperty({
    description: 'iPads only: answered with COMPANION_COMMAND_RESULT once the iPad is locked or unlocked as told',
    required: false,
  })
  commandId?: string;

  @ApiProperty({
    description: 'The server takes COMPANION_PIN_EVENT. Older servers do not send it: keep the events',
    required: false,
  })
  pinEvents?: boolean;

  @ApiProperty({ description: 'iPads only: what decides about photos after a wrong PIN', required: false })
  pinPhotos?: CompanionPinPhotoSettingsDto;
}

export class CompanionAutoLogoffChangedDto {
  @ApiProperty({
    description: 'Seconds without input after which the lock screen signs a person out',
    type: 'integer',
  })
  autoLogoffSeconds!: number;
}

export class CompanionDeviceRenamedDto {
  @ApiProperty({ description: 'New device name' })
  deviceName!: string;
}

export class CompanionUpdateAvailableDto {
  @ApiProperty({ description: 'Direct download URL for the new binary' })
  downloadUrl!: string;

  @ApiProperty({ description: 'New version string' })
  version!: string;

  @ApiProperty({ description: 'SHA-256 hex digest of the binary for integrity verification', required: false })
  sha256?: string;

  @ApiProperty({ description: 'Signed description of the release, passed through from the build', required: false })
  signedRelease?: string;
}

export class CompanionIdleDto {
  @ApiProperty({ description: 'Seconds the machine has been idle' })
  @IsNumber()
  idleSeconds!: number;

  @ApiProperty({ description: 'OS platform', required: false })
  @IsOptional()
  @IsString()
  platform?: string;
}

export class CompanionForegroundAppDto {
  @ApiProperty({ description: 'Application display name' })
  @IsNotEmpty()
  @IsString()
  appName!: string;

  @ApiProperty({ description: 'Bundle ID (macOS only)', required: false })
  @IsOptional()
  @IsString()
  bundleId?: string;

  @ApiProperty({ description: 'Process ID' })
  @IsInt()
  pid!: number;
}

export class CompanionUsbDeviceDto {
  @ApiProperty({ description: 'USB vendor ID (decimal)' })
  @IsInt()
  vendorId!: number;

  @ApiProperty({ description: 'USB product ID (decimal)' })
  @IsInt()
  productId!: number;

  @ApiProperty({ description: 'Manufacturer string from device descriptor', required: false })
  @IsOptional()
  @IsString()
  manufacturer?: string;

  @ApiProperty({ description: 'Product string from device descriptor', required: false })
  @IsOptional()
  @IsString()
  product?: string;

  @ApiProperty({ description: 'Serial number string from device descriptor', required: false })
  @IsOptional()
  @IsString()
  serialNumber?: string;
}

// ─── Socket type ─────────────────────────────────────────────────────────────

export enum CompanionEventType {
  COMPANION_REQUEST_AUTHENTICATION = 'COMPANION_REQUEST_AUTHENTICATION',
  COMPANION_AUTHENTICATE = 'COMPANION_AUTHENTICATE',
  COMPANION_REGISTER = 'COMPANION_REGISTER',
  COMPANION_REGISTER_RESPONSE = 'COMPANION_REGISTER_RESPONSE',
  COMPANION_AUTHENTICATED = 'COMPANION_AUTHENTICATED',
  COMPANION_UNAUTHORIZED = 'COMPANION_UNAUTHORIZED',
  COMPANION_LOCK_PC = 'COMPANION_LOCK_PC',
  COMPANION_UNLOCK_PC = 'COMPANION_UNLOCK_PC',
  COMPANION_COMMAND_RESULT = 'COMPANION_COMMAND_RESULT',
  COMPANION_UPDATE_AVAILABLE = 'COMPANION_UPDATE_AVAILABLE',
  COMPANION_PIN_EVENT_ANSWER = 'COMPANION_PIN_EVENT_ANSWER',
  COMPANION_PIN_PHOTO_ANSWER = 'COMPANION_PIN_PHOTO_ANSWER',
  COMPANION_PIN_PHOTOS_CHANGED = 'COMPANION_PIN_PHOTOS_CHANGED',
  COMPANION_IDLE = 'COMPANION_IDLE',
  COMPANION_ACTIVE = 'COMPANION_ACTIVE',
  COMPANION_DEVICE_RENAMED = 'COMPANION_DEVICE_RENAMED',
  COMPANION_AUTO_LOGOFF_CHANGED = 'COMPANION_AUTO_LOGOFF_CHANGED',
  COMPANION_FOREGROUND_APP = 'COMPANION_FOREGROUND_APP',
  COMPANION_USB_CONNECTED = 'COMPANION_USB_CONNECTED',
  COMPANION_USB_DISCONNECTED = 'COMPANION_USB_DISCONNECTED',
}

export interface CompanionAuthenticatePayload {
  id?: number;
  token?: string;
  platform?: string;
  arch?: string;
  appVersion?: string;
  updateExtension?: string;
  canLock?: boolean;
  cameraAccess?: CameraAccess;
}

export interface CompanionSocket extends Omit<WebSocket, 'send'> {
  id: string;
  deviceId: number | null;
  platform: string | null;
  arch: string | null;
  /** The limits of this connection. */
  connection: CompanionConnection;
  /** The last lock command this connection was sent since the PC signed in. */
  toldLocked?: boolean;
  send: (data: string) => void;
  sendEvent: (type: CompanionEventType, payload: unknown) => void;
}

// ponytail: alias for gateway code that predates CompanionSocket
export type CompanionWebSocket = CompanionSocket;
