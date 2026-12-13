import { ApiProperty } from '@nestjs/swagger';

/** A flow the update could not convert with certainty. */
export class StoppedFlowDto {
  @ApiProperty({ type: String, format: 'date-time' })
  stoppedAt: string;

  @ApiProperty({ description: 'How many problems the repair has to solve', example: 2 })
  problemCount: number;
}
