import { ApiProperty } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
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
import { toNumberArray } from '../../../common/request-transformers';

export const MAX_STATISTICS_DURATION_MS = 3660 * 24 * 60 * 60_000;

/** How many people or resources one request may name. */
export const MAX_STATISTICS_SELECTION = 100;

/** PostgreSQL's integer; a larger id would fail the query instead of matching nothing. */
const MAX_ID = 2_147_483_647;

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

/** A filter on several ids, given as a repeated query parameter. */
const IdListFilter =
  (description: string): PropertyDecorator =>
  (target, key) => {
    [
      Transform(({ value }) => toNumberArray(value)),
      IsOptional(),
      IsArray(),
      ArrayMaxSize(MAX_STATISTICS_SELECTION),
      IsInt({ each: true }),
      IsPositive({ each: true }),
      Max(MAX_ID, { each: true }),
      ApiProperty({ type: [Number], required: false, description }),
    ].forEach((decorate) => decorate(target, key as string));
  };

export class UsageOverviewQueryDto {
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
  @Max(MAX_ID)
  @ApiProperty({ type: Number, required: false, description: 'Only count resources of this group', example: 1 })
  resourceGroupId?: number;

  @IdListFilter('Only count these resources. With a group, a resource must match both.')
  resourceIds?: number[];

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

export class UsageStatisticsQueryDto extends MyUsageStatisticsQueryDto {
  @IdListFilter('Only count what these people did; everybody without it')
  userIds?: number[];
}
