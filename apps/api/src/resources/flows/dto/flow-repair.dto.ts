import { FLOW_REPAIR_PROBLEM_CODES, type FlowRepairProblemCode } from '@attraccess/application-models';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { ResourceFlowEdgeDto } from './resource-flow-edge.dto';
import { ResourceFlowNodeDto } from './resource-flow-node.dto';

export class FlowRepairProblemDto {
  @ApiProperty({ description: 'Null when the problem is not about one node', nullable: true, type: String })
  @IsOptional()
  @IsString()
  nodeId: string | null;

  @ApiProperty({ nullable: true, type: String })
  @IsOptional()
  @IsString()
  nodeName: string | null;

  @ApiProperty({ nullable: true, type: String })
  @IsOptional()
  @IsString()
  nodeType: string | null;

  @ApiProperty({ description: 'The setting, as a path such as `entries[0].value`', nullable: true, type: String })
  @IsOptional()
  @IsString()
  field: string | null;

  @ApiProperty({ description: 'The value as it is stored, secrets masked', nullable: true, type: String })
  @IsOptional()
  @IsString()
  expression: string | null;

  @ApiProperty({ enum: FLOW_REPAIR_PROBLEM_CODES, enumName: 'FlowRepairProblemCode' })
  @IsIn(FLOW_REPAIR_PROBLEM_CODES)
  code: FlowRepairProblemCode;

  @ApiProperty({
    description: 'What the text of the problem needs; which keys there are depends on the code',
    type: 'object',
    additionalProperties: { oneOf: [{ type: 'string' }, { type: 'number' }], nullable: true },
  })
  @IsObject()
  details: Record<string, string | number | null>;
}

export class FlowRepairDto {
  @ApiProperty({ type: String, format: 'date-time' })
  stoppedAt: string;

  @ApiProperty({ description: 'The flow as it was before the update, as formatted JSON with secrets masked' })
  document: string;

  @ApiProperty({ type: FlowRepairProblemDto, isArray: true })
  problems: FlowRepairProblemDto[];
}

export class ValidateFlowDocumentDto {
  @ApiProperty({ description: 'The text of a flow file or a pasted answer: JSON, also inside a Markdown code block' })
  @IsString()
  document: string;

  @ApiPropertyOptional({ description: 'The flow the document is for', type: 'integer' })
  @IsOptional()
  @IsInt()
  flowId?: number;
}

export class FlowDocumentCanvasDto {
  @ApiProperty({ type: ResourceFlowNodeDto, isArray: true })
  nodes: ResourceFlowNodeDto[];

  @ApiProperty({ type: ResourceFlowEdgeDto, isArray: true })
  edges: ResourceFlowEdgeDto[];
}

export class FlowDocumentValidationDto {
  @ApiProperty({
    description: 'The nodes and connections of the document, ready to be shown and saved; null when it is not a flow',
    nullable: true,
    type: FlowDocumentCanvasDto,
  })
  canvas: FlowDocumentCanvasDto | null;

  @ApiProperty({ description: 'The text to show and copy, as formatted JSON when it is JSON, with secrets masked' })
  document: string;

  @ApiProperty({ description: 'Empty when the flow can be used', type: FlowRepairProblemDto, isArray: true })
  problems: FlowRepairProblemDto[];
}

export class FlowRepairPromptRequestDto {
  @ApiProperty({ description: 'The text of the flow to repair' })
  @IsString()
  document: string;

  @ApiProperty({ description: 'The problems the prompt names', type: FlowRepairProblemDto, isArray: true })
  @IsArray()
  @ArrayMaxSize(1000)
  @ValidateNested({ each: true })
  @Type(() => FlowRepairProblemDto)
  problems: FlowRepairProblemDto[];

  @ApiPropertyOptional({ description: 'What the flow should do, in the words of the user' })
  @IsOptional()
  @IsString()
  @MaxLength(10_000)
  description?: string;
}

export class FlowRepairPromptDto {
  @ApiProperty({ description: 'English text to copy into an AI chat. It holds no secrets.' })
  prompt: string;
}
