import { ApiProperty } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsDate,
  IsInt,
  IsOptional,
  IsPositive,
  IsTimeZone,
  Matches,
  Max,
  Validate,
  ValidationArguments,
  ValidatorConstraint,
  ValidatorConstraintInterface,
} from 'class-validator';
import { IdListFilter, MAX_DATABASE_ID } from '../../../common/validation/id-list-filter.decorator';

const MAX_STATISTICS_DURATION_HOURS = 3660 * 24;

/** Dates outside these years are typing errors, and the furthest ones are beyond what PostgreSQL can store. */
const EARLIEST = Date.UTC(1970, 0, 1);
const LATEST = Date.UTC(2200, 0, 1);

@ValidatorConstraint({ name: 'statisticsDateRange', async: false })
class StatisticsDateRangeConstraint implements ValidatorConstraintInterface {
  validate(end: Date, { object }: ValidationArguments): boolean {
    const { start } = object as MyUsageStatisticsQueryDto;
    if (!(start instanceof Date) || !(end instanceof Date)) return false;
    const duration = end.getTime() - start.getTime();
    return (
      start.getTime() >= EARLIEST &&
      end.getTime() <= LATEST &&
      duration > 0 &&
      duration <= MAX_STATISTICS_DURATION_HOURS * 3_600_000
    );
  }

  defaultMessage(): string {
    return 'The date range must be positive, no longer than 10 years and between 1970 and 2200';
  }
}

/** PostgreSQL reads these names as offsets without a summer time; a region with the same clock keeps it. */
const REGION_OF_TIME_ZONE: Record<string, string> = {
  CET: 'Europe/Brussels',
  MET: 'Europe/Brussels',
  EET: 'Europe/Athens',
  WET: 'Europe/Lisbon',
};

export class UsageOverviewQueryDto {
  @Transform(({ value }) => REGION_OF_TIME_ZONE[value] ?? value)
  @IsTimeZone()
  // PostgreSQL reads an offset such as "+01:00" with the opposite sign.
  @Matches(/^[A-Za-z]/, { message: 'timeZone must be the name of a time zone' })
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

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @IsPositive()
  @Max(MAX_DATABASE_ID)
  @ApiProperty({ type: Number, required: false, description: 'Only count resources of this group', example: 1 })
  resourceGroupId?: number;

  @IdListFilter('Only count these resources. With a group, a resource must match both.')
  resourceIds?: number[];

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @IsPositive()
  @Max(MAX_STATISTICS_DURATION_HOURS)
  @ApiProperty({
    type: Number,
    required: false,
    description: 'Leave out sessions longer than this many hours, which somebody probably forgot to end',
    example: 48,
  })
  maxSessionHours?: number;
}

export class UsageStatisticsQueryDto extends MyUsageStatisticsQueryDto {
  @IdListFilter('Only count what these people did; everybody without it')
  userIds?: number[];
}
