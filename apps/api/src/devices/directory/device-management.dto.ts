import {
  DEVICE_ACTION_OUTCOMES,
  type DeviceActionOutcome,
  type DeviceReading,
  type DeviceText,
} from '@attraccess/plugins-backend-sdk';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsBoolean, IsObject, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { DeviceReadingDto, DeviceTextDto } from './device-model.dto';

export class RunDeviceActionDto {
  @ApiProperty({ description: 'The `key` of the part; `main` for a device without parts' })
  @IsString()
  @MaxLength(500)
  part!: string;

  @ApiProperty({ description: 'The `key` of the action' })
  @IsString()
  @MaxLength(500)
  action!: string;

  @ApiProperty({
    type: 'object',
    additionalProperties: true,
    description: 'By argument key; checked against the action, nothing is sent when one does not fit',
  })
  @IsObject()
  arguments!: Record<string, unknown>;

  @ApiPropertyOptional({
    description: 'Required for an action that has a `guard`: the person was asked and confirmed',
  })
  @IsOptional()
  // Implicit conversion would turn "false", "0" or 1 into true: only the boolean `true` confirms a guarded action.
  @Transform(({ obj, key }) => obj[key])
  @IsBoolean()
  confirmed?: boolean;
}

export class DeviceActionRunDto {
  @ApiProperty({ enum: DEVICE_ACTION_OUTCOMES, enumName: 'DeviceActionOutcome' })
  outcome!: DeviceActionOutcome;

  @ApiProperty({ type: String, nullable: true, description: 'A short code or a sentence that says why' })
  reason!: string | null;

  @ApiProperty({
    type: DeviceTextDto,
    nullable: true,
    description: 'The reason in both languages, if it is a sentence',
  })
  reasonText!: DeviceText | null;

  @ApiProperty({ description: 'How long it took, in milliseconds' })
  durationMs!: number;
}

export class ReadDeviceStateDto {
  @ApiProperty()
  @IsString()
  @MaxLength(500)
  part!: string;

  @ApiProperty()
  @IsString()
  @MaxLength(500)
  state!: string;
}

export class DeviceStateReadDto {
  @ApiProperty()
  part!: string;

  @ApiProperty()
  state!: string;

  @ApiProperty({ type: DeviceReadingDto })
  reading!: DeviceReading;
}

export class RenameDeviceDto {
  @ApiProperty({ minLength: 1, maxLength: 200 })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  name!: string;
}
