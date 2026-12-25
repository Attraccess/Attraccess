import { ApiProperty, ApiPropertyOptional, OmitType } from '@nestjs/swagger';
import { IsNotEmpty, IsObject, IsOptional, IsString, MaxLength, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
import { DeviceFlowDto } from '../../../devices/directory/device-directory.dto';
import { DeviceTextDto } from '../../../devices/directory/device-model.dto';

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
