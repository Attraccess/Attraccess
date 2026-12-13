import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsArray, IsBoolean, IsOptional, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
import { ResourceFlowNodeType } from '@attraccess/application-models';
import { ResourceFlowNodeDto } from './resource-flow-node.dto';
import { ResourceFlowEdgeDto } from './resource-flow-edge.dto';

export class ResourceFlowSaveDto {
  @ApiProperty({
    description: 'Array of flow nodes defining the workflow steps',
    type: [ResourceFlowNodeDto],
    example: [
      {
        id: 'TGVgqDzCKXKVr-XGUD5V3',
        type: ResourceFlowNodeType.INPUT_RESOURCE_USAGE_STARTED,
        position: { x: 100, y: 200 },
        data: {},
      },
      {
        id: 'TGVgqDzCKXKVr-XGUD5V4',
        type: ResourceFlowNodeType.OUTPUT_DEVICE_CONTROL,
        position: { x: 300, y: 200 },
        data: { provider: 'companion', deviceId: '7', parts: ['main'], action: 'unlock' },
      },
    ],
  })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ResourceFlowNodeDto)
  nodes: ResourceFlowNodeDto[];

  @ApiProperty({
    description: 'Array of flow edges connecting nodes to define the workflow flow',
    type: [ResourceFlowEdgeDto],
    example: [
      {
        id: 'edge-abc123',
        source: 'TGVgqDzCKXKVr-XGUD5V3',
        target: 'TGVgqDzCKXKVr-XGUD5V4',
      },
    ],
  })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ResourceFlowEdgeDto)
  edges: ResourceFlowEdgeDto[];

  @ApiPropertyOptional({
    description:
      'Must be true to save over a flow the update stopped: the saved canvas takes the place of what it held. Other flows ignore it.',
    example: false,
  })
  @IsOptional()
  @IsBoolean()
  repairsStoppedFlow?: boolean;
}
