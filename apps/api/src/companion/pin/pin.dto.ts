import { ApiProperty } from '@nestjs/swagger';
import {
  CAMERA_ACCESS,
  type CameraAccess,
  PIN_PHOTO_CAMERAS,
  PIN_PHOTO_PROBLEMS,
  type PinPhotoCamera,
  type PinPhotoProblem,
  type PinPhotoSettings,
} from '@attraccess/application-models';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsUUID,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import {
  DEVICE_PIN_EVENTS,
  DEVICE_PIN_PURPOSES,
  type DevicePinEvent,
  type DevicePinPurpose,
} from '../../audit/policies/device-pin';

/** The largest time a JavaScript date can hold. */
const MAX_TIME = 8_640_000_000_000_000;

// ─── Client → Server ─────────────────────────────────────────────────────────

export class CompanionPinCameraDto {
  @ApiProperty({ enum: PIN_PHOTO_CAMERAS })
  @IsIn(PIN_PHOTO_CAMERAS)
  camera!: PinPhotoCamera;

  @ApiProperty({
    description: 'Why there will be no photo; absent while one may come',
    enum: PIN_PHOTO_PROBLEMS,
    required: false,
  })
  @IsOptional()
  @IsIn(PIN_PHOTO_PROBLEMS)
  problem?: PinPhotoProblem;
}

/** Never add anything about the PIN itself: not the PIN, its length, its hash or a hint. */
export class CompanionPinEventDto {
  @ApiProperty({ description: 'UUID the app gave this event. Sent again with the same one, it gets no second entry' })
  @IsUUID()
  id!: string;

  @ApiProperty({ description: 'What happened', enum: DEVICE_PIN_EVENTS })
  @IsIn(DEVICE_PIN_EVENTS)
  kind!: DevicePinEvent;

  @ApiProperty({ description: 'False for a wrong PIN, and when the device stayed locked' })
  @IsBoolean()
  succeeded!: boolean;

  @ApiProperty({ description: 'When it happened, by the clock of the device, in milliseconds since 1970' })
  @IsInt()
  @Min(-MAX_TIME)
  @Max(MAX_TIME)
  happenedAt!: number;

  @ApiProperty({ description: 'What the clock of the device says now, so that the server can correct a wrong one' })
  @IsInt()
  @Min(-MAX_TIME)
  @Max(MAX_TIME)
  sentAt!: number;

  @ApiProperty({ description: 'Wrong PINs in a row, this one included', required: false })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(1_000_000_000)
  wrongTries?: number;

  @ApiProperty({ description: 'PCs: what the PIN was entered for', enum: DEVICE_PIN_PURPOSES, required: false })
  @IsOptional()
  @IsIn(DEVICE_PIN_PURPOSES)
  purpose?: DevicePinPurpose;

  @ApiProperty({ description: 'Events before this one that the app gave up, because too many waited', required: false })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(1_000_000_000)
  lost?: number;

  @ApiProperty({
    description: 'iPads: the cameras that take a photo of this wrong PIN',
    type: [CompanionPinCameraDto],
    required: false,
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(PIN_PHOTO_CAMERAS.length)
  @ArrayUnique(({ camera }: CompanionPinCameraDto) => camera)
  @ValidateNested({ each: true })
  @Type(() => CompanionPinCameraDto)
  cameras?: CompanionPinCameraDto[];
}

export class CompanionPinPhotoDto extends CompanionPinCameraDto {
  @ApiProperty({ description: 'The ID of the event the photo belongs to' })
  @IsUUID()
  eventId!: string;
}

export class CompanionPinPhotosChoiceDto {
  @ApiProperty({ description: 'The answer given during the setup of the iPad. Counts only while there is none' })
  @IsBoolean()
  photos!: boolean;
}

export class CompanionCameraAccessDto {
  @ApiProperty({ description: 'Whether the app may use the camera', enum: CAMERA_ACCESS })
  @IsIn(CAMERA_ACCESS)
  access!: CameraAccess;
}

// ─── Server → Client ─────────────────────────────────────────────────────────

export const PIN_EVENT_STATUSES = ['recorded', 'ignored', 'later'] as const;

export class CompanionPinEventAnswerDto {
  @ApiProperty({ description: 'The ID of the event' })
  id!: string;

  @ApiProperty({
    description: 'recorded and ignored (nothing is recorded): forget the event. later: keep it and send it again',
    enum: PIN_EVENT_STATUSES,
  })
  status!: (typeof PIN_EVENT_STATUSES)[number];

  @ApiProperty({ description: 'Whether the server waits for photos of this event' })
  photos!: boolean;
}

export const PIN_PHOTO_STATUSES = ['upload', 'done', 'later'] as const;

export class CompanionPinPhotoAnswerDto {
  @ApiProperty({ description: 'The ID of the event' })
  eventId!: string;

  @ApiProperty({ enum: PIN_PHOTO_CAMERAS })
  camera!: PinPhotoCamera;

  @ApiProperty({
    description: 'upload: send it now with the token. done: delete it. later: keep it and ask again',
    enum: PIN_PHOTO_STATUSES,
  })
  status!: (typeof PIN_PHOTO_STATUSES)[number];

  @ApiProperty({ description: 'For one POST to /api/companion/pin-photos, as X-Upload-Token', required: false })
  token?: string;
}

export class CompanionPinPhotoSettingsDto implements PinPhotoSettings {
  @ApiProperty({ description: 'Whether the server allows photos after a wrong PIN on any iPad' })
  allowed!: boolean;

  @ApiProperty({ description: 'Whether the server records the wrong PIN a photo would belong to' })
  recorded!: boolean;

  @ApiProperty({ description: 'The choice for this iPad; null until somebody chose', type: Boolean, nullable: true })
  chosen!: boolean | null;

  @ApiProperty({ description: 'Whether the PIN screen says that photos are taken' })
  notice!: boolean;
}
