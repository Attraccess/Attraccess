import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsDate,
  IsInt,
  IsOptional,
  IsPositive,
  IsTimeZone,
  Validate,
  ValidationArguments,
  ValidatorConstraint,
  ValidatorConstraintInterface,
} from 'class-validator';

export const MAX_STATISTICS_DURATION_MS = 3660 * 24 * 60 * 60_000;

@ValidatorConstraint({ name: 'statisticsDateRange', async: false })
class StatisticsDateRangeConstraint implements ValidatorConstraintInterface {
  validate(end: Date, { object }: ValidationArguments): boolean {
    const { start } = object as MyUsageStatisticsQueryDto;
    if (!(start instanceof Date) || !(end instanceof Date)) return false;
    const duration = end.getTime() - start.getTime();
    return duration > 0 && duration <= MAX_STATISTICS_DURATION_MS;
  }

  defaultMessage(): string {
    return 'The date range must be positive and no longer than 10 years';
  }
}

export class UsageOverviewQueryDto {
  @IsTimeZone()
  @ApiProperty({
    type: String,
    description: 'IANA time zone that decides on which day and at which hour a session started',
    example: 'Europe/Berlin',
  })
  timeZone!: string;
}

export class MyUsageStatisticsQueryDto extends UsageOverviewQueryDto {
  @Type(() => Date)
  @IsDate()
  @ApiProperty({ type: Date, description: 'The start of the range', example: '2026-01-01T00:00:00.000Z' })
  start!: Date;

  @Type(() => Date)
  @IsDate()
  @Validate(StatisticsDateRangeConstraint)
  @ApiProperty({ type: Date, description: 'The end of the range', example: '2026-12-31T23:59:59.999Z' })
  end!: Date;
}

export class UsageStatisticsQueryDto extends MyUsageStatisticsQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @IsPositive()
  @ApiProperty({ type: Number, required: false, description: 'Only count machines of this resource group', example: 1 })
  resourceGroupId?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @IsPositive()
  @ApiProperty({
    type: Number,
    required: false,
    description: 'Leave out sessions longer than this many hours, which somebody probably forgot to end',
    example: 48,
  })
  maxSessionHours?: number;
}
