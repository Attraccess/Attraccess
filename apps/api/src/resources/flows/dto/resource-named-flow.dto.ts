import { ApiProperty } from '@nestjs/swagger';
import { StoppedFlowDto } from './stopped-flow.dto';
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

  @ApiProperty({
    description: 'How the flow is edited: with the wizard (simple) or on the canvas (advanced)',
    enum: ['simple', 'advanced'],
    example: 'simple',
  })
  editorMode: 'simple' | 'advanced';

  @ApiProperty({
    description: 'Set while the flow waits for its repair: it has no nodes then and never runs',
    nullable: true,
    type: StoppedFlowDto,
  })
  stopped: StoppedFlowDto | null;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt: Date;

  @ApiProperty({ type: String, format: 'date-time' })
  updatedAt: Date;
}

export class ResourceFlowSummaryDto extends ResourceFlowDto {
  @ApiProperty({ description: 'How many nodes the flow has', example: 4 })
  nodeCount: number;
}
