import { ApiProperty } from '@nestjs/swagger';
import { CreateGlobalFlowDto, UpdateGlobalFlowDto } from './global-flow.dto';

/** The same fields and limits as a global flow. */
export class CreateResourceFlowDto extends CreateGlobalFlowDto {}

export class UpdateResourceFlowDto extends UpdateGlobalFlowDto {}

export class ResourceFlowDto {
  @ApiProperty({ example: 1 })
  id: number;

  @ApiProperty({ description: 'The name of the flow', example: 'Main flow' })
  name: string;

  @ApiProperty({ nullable: true, type: String })
  description: string | null;

  @ApiProperty({ description: 'Disabled flows never run', example: true })
  enabled: boolean;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt: Date;

  @ApiProperty({ type: String, format: 'date-time' })
  updatedAt: Date;
}

export class ResourceFlowSummaryDto extends ResourceFlowDto {
  @ApiProperty({ description: 'How many nodes the flow has', example: 4 })
  nodeCount: number;
}
