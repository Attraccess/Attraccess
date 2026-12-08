import { USAGE_HISTORY_SORT_FIELDS } from '@attraccess/application-models';
import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsDate, IsInt, IsNumber, IsOptional, IsPositive, Min } from 'class-validator';
import { SortOptionsDto } from '../../../types/request';

export class GetResourceHistoryQueryDto extends SortOptionsDto(USAGE_HISTORY_SORT_FIELDS, 'UsageHistorySortField') {
  @IsNumber()
  @IsOptional()
  @IsPositive()
  @IsInt()
  @Min(1)
  @Type(() => Number)
  @ApiProperty({
    description: 'The page number to retrieve',
    example: 1,
    required: false,
  })
  page?: number = 1;

  @IsNumber()
  @IsOptional()
  @IsPositive()
  @IsInt()
  @Min(1)
  @Type(() => Number)
  @ApiProperty({
    description: 'The number of items per page',
    example: 10,
    required: false,
  })
  limit?: number = 10;

  @IsNumber()
  @IsOptional()
  @IsPositive()
  @IsInt()
  @Min(1)
  @Type(() => Number)
  @ApiProperty({
    description: 'The user ID to filter by',
    example: 1,
    required: false,
  })
  userId?: number;

  @IsOptional()
  @Type(() => Date)
  @IsDate()
  @ApiProperty({
    description: 'Only sessions that started at or after this time (ISO 8601)',
    type: String,
    format: 'date-time',
    required: false,
  })
  startedAfter?: Date;
}
