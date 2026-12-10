import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class StartReadinessReasonDto {
  @ApiProperty({ description: 'Machine-readable reason code', example: 'METER_NOT_CONFIGURED' })
  code: string;

  @ApiPropertyOptional({ description: 'The meter the reason is about', type: Number })
  meterId?: number;

  @ApiPropertyOptional({ description: 'Name of that meter', type: String })
  meterName?: string;

  @ApiPropertyOptional({
    description: 'What is missing in the setup, as in the metering status',
    type: [String],
    example: ['start-trigger-missing'],
  })
  problems?: string[];
}

export class StartReadinessResponseDto {
  @ApiProperty({ description: 'False when every session start would be refused because of the setup' })
  ready: boolean;

  @ApiProperty({
    description: 'Why not; empty when ready and for callers without `resources.update`',
    type: [StartReadinessReasonDto],
  })
  reasons: StartReadinessReasonDto[];
}
