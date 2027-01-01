import { ApiProperty, PartialType } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsDefined,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsObject,
  IsPositive,
  IsString,
  Matches,
  Max,
  MaxLength,
  Validate,
  ValidateIf,
  ValidateNested,
  ValidationArguments,
  ValidatorConstraint,
  ValidatorConstraintInterface,
} from 'class-validator';
import { MAX_DATABASE_ID } from '../../../common/validation/id-list-filter.decorator';
import { STATISTICS_VIEW_PERIODS, type StatisticsViewPeriod } from '../statistics-view-store.port';

export const MAX_STATISTICS_VIEW_NAME_LENGTH = 100;
const MAX_IDS = 100;
const MAX_RANGE_DAYS = 3660;
/** The session lengths the statistics page offers; it cannot apply another one. */
const SESSION_HOURS = [24, 48, 72];
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** The UTC time of a calendar day that exists, within the years the statistics accept. */
function dayTime(value: unknown): number | null {
  if (typeof value !== 'string' || !DAY.test(value)) return null;
  const time = Date.parse(`${value}T00:00:00.000Z`);
  if (Number.isNaN(time) || new Date(time).toISOString().slice(0, 10) !== value) return null;
  return time >= Date.UTC(1970, 0, 1) && time < Date.UTC(2200, 0, 1) ? time : null;
}

@ValidatorConstraint({ name: 'statisticsViewRange' })
class CustomRangeConstraint implements ValidatorConstraintInterface {
  validate(end: unknown, { object }: ValidationArguments): boolean {
    const startTime = dayTime((object as StatisticsViewFiltersDto).start);
    const endTime = dayTime(end);
    if (startTime === null || endTime === null) return false;
    const days = (endTime - startTime) / 86_400_000 + 1;
    return days >= 1 && days <= MAX_RANGE_DAYS;
  }

  defaultMessage(): string {
    return 'A custom range needs a start and an end day, in order, no longer than 10 years and between 1970 and 2200';
  }
}

const IdList = (description: string): PropertyDecorator => {
  const decorators = [
    IsArray(),
    ArrayMaxSize(MAX_IDS),
    ArrayUnique(),
    IsInt({ each: true }),
    IsPositive({ each: true }),
    Max(MAX_DATABASE_ID, { each: true }),
    ApiProperty({ type: [Number], description }),
  ];
  return (target, key) => decorators.forEach((decorate) => decorate(target, key));
};

const isSet = (value: unknown) => value !== null && value !== undefined;

export class StatisticsViewFiltersDto {
  @ApiProperty({ enum: STATISTICS_VIEW_PERIODS, enumName: 'StatisticsViewPeriod' })
  @IsIn(STATISTICS_VIEW_PERIODS)
  period!: StatisticsViewPeriod;

  @ApiProperty({ type: String, required: false, nullable: true, description: 'First day of a custom range' })
  @ValidateIf((filters: StatisticsViewFiltersDto) => filters.period === 'custom')
  @Matches(DAY)
  start?: string | null;

  @ApiProperty({ type: String, required: false, nullable: true, description: 'Last day of a custom range' })
  @ValidateIf((filters: StatisticsViewFiltersDto) => filters.period === 'custom')
  @Validate(CustomRangeConstraint)
  end?: string | null;

  @IdList('People; everybody when empty')
  userIds!: number[];

  @IdList('Resources; all when empty')
  resourceIds!: number[];

  @ApiProperty({ type: Number, required: false, nullable: true })
  @ValidateIf((_, value) => isSet(value))
  @IsInt()
  @IsPositive()
  @Max(MAX_DATABASE_ID)
  groupId?: number | null;

  @ApiProperty({ type: Number, required: false, nullable: true })
  @ValidateIf((_, value) => isSet(value))
  @IsIn(SESSION_HOURS)
  maxSessionHours?: number | null;
}

export class CreateStatisticsViewDto {
  @ApiProperty({ maxLength: MAX_STATISTICS_VIEW_NAME_LENGTH, example: 'Laser cutter, last month' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsNotEmpty()
  @MaxLength(MAX_STATISTICS_VIEW_NAME_LENGTH)
  name!: string;

  @ApiProperty({ type: StatisticsViewFiltersDto })
  @IsDefined()
  // An array would pass ValidateNested, which checks each of its entries.
  @IsObject()
  @ValidateNested()
  @Type(() => StatisticsViewFiltersDto)
  filters!: StatisticsViewFiltersDto;

  @ApiProperty({ required: false, description: 'Make this the view the statistics page starts with' })
  @ValidateIf((_, value) => value !== undefined)
  @IsBoolean()
  isStartView?: boolean;
}

/** Only the given fields change; `filters` replaces the stored filters as a whole. */
export class UpdateStatisticsViewDto extends PartialType(CreateStatisticsViewDto) {}

export class StatisticsViewDto {
  @ApiProperty()
  id!: number;

  @ApiProperty()
  name!: string;

  @ApiProperty()
  isStartView!: boolean;

  @ApiProperty({ type: StatisticsViewFiltersDto })
  filters!: StatisticsViewFiltersDto;
}
