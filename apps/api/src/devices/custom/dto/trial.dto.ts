// Trying out a device before it is saved.
import { DEVICE_ACTION_OUTCOMES, type DeviceActionOutcome, type DeviceReading } from '@attraccess/plugins-backend-sdk';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsBoolean, IsInt, IsObject, IsOptional, IsString, IsUUID, Max, MaxLength, Min } from 'class-validator';
import { DeviceReadingDto } from '../../directory/device-model.dto';
import { DEFINITION } from './custom-device.dto';

export const DEFAULT_LISTEN_SECONDS = 30;
export const MAX_LISTEN_SECONDS = 120;

class TrialDto {
  @ApiProperty({
    ...DEFINITION,
    description: 'The device as it stands in the form. Only the tried part and its connection have to be complete.',
  })
  @IsObject()
  definition!: Record<string, unknown>;

  @ApiPropertyOptional({
    format: 'uuid',
    description: 'The saved device whose stored secrets are used for secret values that are null',
  })
  @IsOptional()
  @IsUUID()
  deviceId?: string;
}

class ListeningTrialDto extends TrialDto {
  @ApiPropertyOptional({
    type: 'integer',
    minimum: 1,
    maximum: MAX_LISTEN_SECONDS,
    default: DEFAULT_LISTEN_SECONDS,
    description: 'How long to wait for an MQTT message',
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(MAX_LISTEN_SECONDS)
  seconds?: number;
}

export class TestCustomDeviceConnectionDto extends TrialDto {
  @ApiProperty({ description: 'The `id` of the connection' })
  @IsString()
  @MaxLength(80)
  connectionId!: string;
}

export class TestCustomDeviceStateDto extends ListeningTrialDto {
  @ApiProperty({ description: 'The `key` of the state' })
  @IsString()
  @MaxLength(80)
  stateKey!: string;
}

export class TestCustomDeviceEventDto extends ListeningTrialDto {
  @ApiProperty({ description: 'The `key` of the event' })
  @IsString()
  @MaxLength(80)
  eventKey!: string;
}

export class TestCustomDeviceActionDto extends TrialDto {
  @ApiProperty({ description: 'The `key` of the action' })
  @IsString()
  @MaxLength(80)
  actionKey!: string;

  @ApiPropertyOptional({ type: 'object', additionalProperties: true, description: 'By argument key' })
  @IsOptional()
  @IsObject()
  arguments?: Record<string, unknown>;

  @ApiPropertyOptional({ description: 'The name in the form, for the audit log' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  deviceName?: string;

  @ApiPropertyOptional({
    description: 'Required for an action of a lock (`type: lock`): the person was asked and confirmed',
  })
  @IsOptional()
  // Implicit conversion would turn "false", "0" or 1 into true: only the boolean `true` confirms a guarded action.
  @Transform(({ obj, key }) => obj[key])
  @IsBoolean()
  confirmed?: boolean;
}

const REASON = {
  type: String,
  nullable: true,
  description: 'A code of `CUSTOM_DEVICE_REASONS`, `HTTP <status>` or a sentence',
} as const;

export class CustomDeviceConnectionTestDto {
  @ApiProperty()
  works!: boolean;

  @ApiProperty(REASON)
  reason!: string | null;

  @ApiProperty({
    type: Number,
    nullable: true,
    description: 'HTTP only. Any answer but 401 and 403 counts as working.',
  })
  status!: number | null;
}

export class CustomDeviceStateTestDto {
  @ApiProperty({ type: String, nullable: true, description: 'What the device sent, shortened; null: nothing' })
  raw!: string | null;

  @ApiProperty({ description: 'Whether `raw` was shortened' })
  truncated!: boolean;

  @ApiProperty({ type: DeviceReadingDto, description: 'The value taken from it, or why there is none' })
  reading!: DeviceReading;
}

export class CustomDeviceActionTestDto {
  @ApiProperty({ enum: DEVICE_ACTION_OUTCOMES, enumName: 'DeviceActionOutcome' })
  outcome!: DeviceActionOutcome;

  @ApiProperty(REASON)
  reason!: string | null;

  @ApiProperty({ nullable: true, description: 'What the device answered; shortened to a text when it is very long' })
  data!: unknown;

  @ApiProperty({ description: 'Whether `data` was shortened' })
  truncated!: boolean;
}

export class CustomDeviceMessageDto {
  @ApiProperty()
  topic!: string;

  @ApiProperty({ description: 'The message, shortened when it is very long' })
  text!: string;

  @ApiProperty({ description: 'The broker kept it' })
  retained!: boolean;

  @ApiProperty({ type: String, format: 'date-time' })
  receivedAt!: string;
}

export class CustomDeviceEventTestDto {
  @ApiProperty({ type: CustomDeviceMessageDto, nullable: true, description: 'The first message that is the event' })
  event!: CustomDeviceMessageDto | null;

  @ApiProperty({ ...REASON, description: 'Why there is no event: `no_reply` when nothing came in time' })
  reason!: string | null;

  @ApiProperty({
    type: CustomDeviceMessageDto,
    isArray: true,
    description: 'Messages on the topic that do not count, the last 10',
  })
  ignored!: CustomDeviceMessageDto[];
}
