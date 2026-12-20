import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsArray, IsOptional, IsString, MaxLength, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
import { ResourceFlowNodeDto } from './resource-flow-node.dto';
import { ResourceFlowEdgeDto } from './resource-flow-edge.dto';

export class FlowEditLeaseHolderDto {
  @ApiProperty({ description: 'The user who edits the flow', example: 3 })
  userId!: number;

  @ApiProperty({ description: 'Their name as the app shows it', example: 'Ada Lovelace' })
  displayName!: string;
}

export class FlowTestStateDto {
  @ApiProperty({ description: 'The id of the test; its log entries carry it as testRunId' })
  id!: string;

  @ApiProperty({ type: String, format: 'date-time' })
  startedAt!: string;

  @ApiProperty({ description: 'The test waits for a trigger until then', type: String, format: 'date-time' })
  expiresAt!: string;

  @ApiProperty({
    description: '"Load input data": the run stops before this node. Null for a test of the whole flow',
    type: String,
    nullable: true,
  })
  targetNodeId!: string | null;

  @ApiProperty({ description: 'When a trigger started the run', type: String, format: 'date-time', nullable: true })
  claimedAt!: string | null;

  @ApiProperty({ description: 'When the run ended', type: String, format: 'date-time', nullable: true })
  finishedAt!: string | null;

  @ApiProperty({ description: 'Whether the run failed; null until it ended', type: Boolean, nullable: true })
  failed!: boolean | null;
}

export class FlowEditLeaseDto {
  @ApiProperty({ type: FlowEditLeaseHolderDto })
  holder!: FlowEditLeaseHolderDto;

  @ApiProperty({ description: 'Since when the flow is edited (and paused)', type: String, format: 'date-time' })
  startedAt!: string;

  @ApiProperty({
    description: 'The flow runs again after this unless the editor renews the lease',
    type: String,
    format: 'date-time',
  })
  expiresAt!: string;

  @ApiProperty({ type: FlowTestStateDto, nullable: true })
  test!: FlowTestStateDto | null;
}

export class FlowEditSessionDto {
  @ApiProperty({
    description: 'The active edit lease; while there is one, the flow is paused. Null when nobody edits the flow',
    type: FlowEditLeaseDto,
    nullable: true,
  })
  lease!: FlowEditLeaseDto | null;

  @ApiProperty({ description: 'Whether the lease belongs to the user who asked' })
  isMine!: boolean;

  @ApiProperty({ description: 'How long a lease lasts after its last renewal, in milliseconds', example: 60000 })
  leaseMs!: number;
}

export class StartFlowTestDto {
  @ApiProperty({ description: 'The nodes of the unsaved canvas to test', type: [ResourceFlowNodeDto] })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ResourceFlowNodeDto)
  nodes!: ResourceFlowNodeDto[];

  @ApiProperty({ description: 'The edges of the unsaved canvas to test', type: [ResourceFlowEdgeDto] })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ResourceFlowEdgeDto)
  edges!: ResourceFlowEdgeDto[];

  @ApiPropertyOptional({
    description:
      '"Load input data": run only the nodes on the way from a trigger to this node, and stop before it. Omit to test the whole flow',
  })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  targetNodeId?: string;
}
