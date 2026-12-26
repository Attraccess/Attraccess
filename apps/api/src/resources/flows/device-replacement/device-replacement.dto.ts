import { ApiProperty, ApiPropertyOptional, OmitType } from '@nestjs/swagger';
import { IsBoolean, IsNotEmpty, IsObject, IsOptional, IsString, MaxLength, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
import { DeviceFlowDto } from '../../../devices/directory/device-directory.dto';
import { DeviceTextDto } from '../../../devices/directory/device-model.dto';
import type { Matches } from './matches';

export class ReplacementDeviceDto {
  @ApiProperty({ type: String })
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  provider!: string;

  @ApiProperty({ type: String })
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  deviceId!: string;
}

export class NamedReplacementDeviceDto extends ReplacementDeviceDto {
  @ApiProperty({ type: String })
  name!: string;

  @ApiProperty({ type: String })
  providerName!: string;
}

export class ReplaceDeviceDto {
  @ApiPropertyOptional({
    type: ReplacementDeviceDto,
    description: 'The device that takes over. Without it, the one this device says it is replaced by.',
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => ReplacementDeviceDto)
  to?: ReplacementDeviceDto;

  @ApiPropertyOptional({
    type: 'object',
    additionalProperties: { type: 'string' },
    description: 'Part keys of this device to those of the other one; a part not listed keeps its key.',
  })
  @IsOptional()
  @IsObject()
  parts?: Record<string, string>;

  @ApiPropertyOptional({
    type: 'object',
    additionalProperties: true,
    description:
      'What a person matched by hand: under `states`, `actions` and `events`, by the key on this device, the `key` on the other one, with its `part`, the names of the `arguments` there and the `filters` to set. A match changes nothing about what has to be the same.',
  })
  @IsOptional()
  @IsObject()
  matches?: Matches;

  @ApiPropertyOptional({
    type: Boolean,
    description:
      'Also change steps that ignore a lost connection to the MQTT server, where the other device has no such setting: the setting is removed, so the flow reacts to a lost connection.',
  })
  @IsOptional()
  @IsBoolean()
  dropIgnoreConnectionLoss?: boolean;
}

export class ReplacementConflictDto {
  @ApiProperty({ type: String, nullable: true, description: 'Null when the whole flow is in the way' })
  nodeId!: string | null;

  @ApiProperty({ type: String, nullable: true })
  nodeType!: string | null;

  @ApiProperty({ type: String })
  code!: string;

  @ApiProperty({ type: DeviceTextDto })
  text!: DeviceTextDto;
}

export class ReplacementFlowDto extends OmitType(DeviceFlowDto, ['id'] as const) {
  @ApiProperty({ type: Number })
  flowId!: number;

  @ApiProperty({ enum: ['convertible', 'converted', 'conflict'] })
  status!: 'convertible' | 'converted' | 'conflict';

  @ApiProperty({ type: [ReplacementConflictDto] })
  conflicts!: ReplacementConflictDto[];
}

export class ReplacementHiddenDto {
  @ApiProperty({ type: Number, description: 'Changed or changeable flows of resources the person may not see' })
  converted!: number;

  @ApiProperty({ type: Number })
  conflicts!: number;
}

export class ReplacementReportDto {
  @ApiProperty({ type: ReplacementDeviceDto })
  from!: ReplacementDeviceDto;

  @ApiProperty({ type: ReplacementDeviceDto })
  to!: ReplacementDeviceDto;

  @ApiProperty({ type: [ReplacementFlowDto] })
  flows!: ReplacementFlowDto[];

  @ApiProperty({ type: ReplacementHiddenDto })
  hidden!: ReplacementHiddenDto;

  @ApiProperty({
    type: Number,
    description:
      'Flows, hidden ones included, that only have to wait: for the end of a session or of an edit, or because they changed meanwhile. Another try can change them.',
  })
  waiting!: number;
}

export class ReplacementOverviewDto {
  @ApiProperty({ type: NamedReplacementDeviceDto, nullable: true, description: 'What stands for this device' })
  replacedBy!: NamedReplacementDeviceDto | null;

  @ApiProperty({ type: [NamedReplacementDeviceDto], description: 'What this device stands for' })
  replaces!: NamedReplacementDeviceDto[];

  @ApiProperty({
    type: [ReplacementReportDto],
    description: 'Flows that still name a replaced device, with what stands in the way',
  })
  pending!: ReplacementReportDto[];
}

export class KeyMatchDto {
  @ApiPropertyOptional({ type: String })
  part?: string;

  @ApiProperty({ type: String })
  key!: string;

  @ApiPropertyOptional({ type: 'object', additionalProperties: { type: 'string' } })
  arguments?: Record<string, string>;

  @ApiPropertyOptional({ type: 'object', additionalProperties: { type: 'string' } })
  filters?: Record<string, string>;
}

export class UsedByFlowsDto {
  @ApiProperty({ enum: ['states', 'actions', 'events'] })
  kind!: 'states' | 'actions' | 'events';

  @ApiProperty({ type: String })
  key!: string;

  @ApiProperty({ type: DeviceTextDto })
  name!: DeviceTextDto;

  @ApiPropertyOptional({ type: String, nullable: true })
  unit?: string | null;

  @ApiPropertyOptional({
    type: 'object',
    additionalProperties: true,
    description: 'What of the other device is probably the same; left out when that is unclear',
  })
  suggestion?: KeyMatchDto;
}

export class ReplacementMatchingDto {
  @ApiProperty({ type: [UsedByFlowsDto], description: 'The values, actions and events of this device that flows use' })
  used!: UsedByFlowsDto[];
}

export class MqttReplacementDto {
  @ApiProperty({ type: String, description: 'The MQTT device' })
  id!: string;

  @ApiProperty({ type: String })
  name!: string;

  @ApiProperty({ type: NamedReplacementDeviceDto, description: 'The device it is probably the same as' })
  target!: NamedReplacementDeviceDto;

  @ApiProperty({ type: String, description: 'The topic both use' })
  topic!: string;

  @ApiProperty({ type: Number, description: 'How many flows use the MQTT device' })
  flows!: number;

  @ApiProperty({ type: Boolean, description: 'Somebody said that both shall stay' })
  keptBoth!: boolean;
}
