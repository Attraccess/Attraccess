import { ApiProperty } from '@nestjs/swagger';
import { IsString, IsOptional, IsDateString } from 'class-validator';

export class CreateMaintenanceDto {
  @ApiProperty({
    description: 'When the maintenance starts. It is active from then until it is finished.',
    type: String,
    format: 'date-time',
    example: '2025-01-01T10:00:00.000Z',
  })
  @IsDateString()
  startTime: string;

  @ApiProperty({
    description:
      'Expected end, for information only. The maintenance stays active until it is finished. Must be after startTime.',
    type: String,
    format: 'date-time',
    example: '2025-01-01T18:00:00.000Z',
    required: false,
  })
  @IsDateString()
  @IsOptional()
  endTime?: string;

  @ApiProperty({
    description: 'The reason for the maintenance',
    example: 'Scheduled maintenance for software updates',
    required: false,
  })
  @IsString()
  @IsOptional()
  reason?: string;
}
