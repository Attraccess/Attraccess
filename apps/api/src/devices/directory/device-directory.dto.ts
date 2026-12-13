import type { FlowScope } from '@attraccess/application-models';
import type { DeviceText } from '@attraccess/plugins-backend-sdk';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength } from 'class-validator';
import { DevicePartDto, DeviceSummaryDto, DeviceTextDto, DeviceValueDto } from './device-model.dto';
import { MISSING_REASONS, type MissingReason } from './node-use';

export const PROVIDER_STATUSES = ['ready', 'not_ready', 'not_answering', 'missing'] as const;
export type ProviderStatus = (typeof PROVIDER_STATUSES)[number];

const MISSING = { enum: MISSING_REASONS, enumName: 'DeviceMissingReason', nullable: true } as const;

export class DeviceProviderDto {
  @ApiProperty({ example: 'matter' })
  key!: string;

  @ApiProperty({ example: 'Matter', description: 'The key while the provider is missing' })
  name!: string;

  @ApiProperty({ description: 'Same as the status `ready`' })
  ready!: boolean;

  @ApiProperty({
    enum: PROVIDER_STATUSES,
    enumName: 'DeviceProviderStatus',
    description: '`missing`: flows use it, but its plugin is missing, disabled or not licensed',
  })
  status!: ProviderStatus;

  @ApiProperty({ type: DeviceTextDto, nullable: true })
  reason!: DeviceText | null;
}

export class DeviceFlowDto {
  @ApiProperty()
  id!: number;

  @ApiProperty()
  name!: string;

  @ApiProperty()
  enabled!: boolean;

  @ApiProperty({ description: 'It was stopped by an update and does not run until it is repaired' })
  stopped!: boolean;

  @ApiProperty({ enum: ['resource', 'global'] })
  scope!: FlowScope;

  @ApiProperty({ type: Number, nullable: true })
  resourceId!: number | null;

  @ApiProperty({ type: String, nullable: true })
  resourceName!: string | null;
}

/** What one flow node uses of the device. */
export class DeviceNodeUseDto {
  @ApiProperty({ type: String, nullable: true, description: 'The label of its result' })
  label!: string | null;

  @ApiProperty({ type: String, isArray: true })
  parts!: string[];

  @ApiProperty({ type: String, nullable: true })
  state!: string | null;

  @ApiProperty({ type: String, nullable: true })
  event!: string | null;

  @ApiProperty({ type: String, nullable: true })
  action!: string | null;
}

export class DeviceFlowNodeDto extends DeviceNodeUseDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({ example: 'output.device.control' })
  type!: string;
}

export class DeviceFlowWithNodesDto extends DeviceFlowDto {
  @ApiProperty({ type: DeviceFlowNodeDto, isArray: true })
  nodes!: DeviceFlowNodeDto[];
}

export class DeviceFlowsDto {
  @ApiProperty({ type: DeviceFlowWithNodesDto, isArray: true })
  flows!: DeviceFlowWithNodesDto[];
}

export class DeviceListItemDto extends DeviceSummaryDto {
  @ApiProperty({ ...MISSING, description: 'Why a device that flows use is not there; null for every other one' })
  missing!: MissingReason | null;

  @ApiProperty({ type: DeviceFlowDto, isArray: true })
  flows!: DeviceFlowDto[];

  @ApiProperty({ type: DeviceValueDto, isArray: true })
  values!: DeviceValueDto[];
}

export class DeviceListDto {
  @ApiProperty({ type: DeviceProviderDto, isArray: true })
  providers!: DeviceProviderDto[];

  @ApiProperty({ type: DeviceListItemDto, isArray: true })
  devices!: DeviceListItemDto[];
}

export class DeviceDetailsDto extends DeviceSummaryDto {
  @ApiProperty({ ...MISSING, description: 'Why a device that flows use is not there; it then has no parts' })
  missing!: MissingReason | null;

  @ApiProperty({ type: DevicePartDto, isArray: true })
  parts!: DevicePartDto[];

  @ApiProperty({ type: DeviceFlowWithNodesDto, isArray: true })
  flows!: DeviceFlowWithNodesDto[];
}

/** Only the flows with a node that uses this; everything given has to match. */
export class DeviceFlowsQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  part?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  state?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  event?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  action?: string;
}

export class ResourceDeviceNodeDto extends DeviceNodeUseDto {
  @ApiProperty()
  flowId!: number;

  @ApiProperty()
  flowName!: string;

  @ApiProperty()
  flowEnabled!: boolean;

  @ApiProperty()
  nodeId!: string;

  @ApiProperty({ example: 'output.device.control' })
  type!: string;

  @ApiProperty({ ...MISSING, description: 'What this node names and the device does not have' })
  missing!: MissingReason | null;
}

export class ResourceDeviceDto extends DeviceSummaryDto {
  @ApiProperty({ ...MISSING, description: 'The first problem of its nodes; null when everything they use is there' })
  missing!: MissingReason | null;

  @ApiProperty({ type: DeviceValueDto, isArray: true, description: 'The values the nodes use' })
  values!: DeviceValueDto[];

  @ApiProperty({ type: ResourceDeviceNodeDto, isArray: true })
  nodes!: ResourceDeviceNodeDto[];
}

export class ResourceDevicesDto {
  @ApiProperty({ type: ResourceDeviceDto, isArray: true })
  devices!: ResourceDeviceDto[];
}
