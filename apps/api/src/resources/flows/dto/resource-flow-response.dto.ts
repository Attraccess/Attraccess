import { ApiProperty } from '@nestjs/swagger';
import { IsArray, IsOptional, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
import { ResourceFlowNodeType } from '@attraccess/application-models';
import { ResourceFlowNodeDto } from './resource-flow-node.dto';
import { ResourceFlowEdgeDto } from './resource-flow-edge.dto';
import { ValidationErrorDto } from './validation-error.dto';
import type { ValidationError } from '../resource-flows.service';

export class ResourceFlowResponseDto {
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

  @ApiProperty({
    description: 'Validation errors for nodes, if any',
    type: [ValidationErrorDto],
    required: false,
    example: [
      {
        nodeId: 'TGVgqDzCKXKVr-XGUD5V4',
        nodeType: 'output.device.control',
        field: 'action',
        code: 'required',
        message: 'This field is required.',
      },
    ],
  })
  @IsArray()
  @IsOptional()
  @ValidateNested({ each: true })
  @Type(() => ValidationErrorDto)
  validationErrors?: ValidationError[];
}
