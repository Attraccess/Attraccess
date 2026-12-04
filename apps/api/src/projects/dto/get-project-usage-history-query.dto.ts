import { ApiPropertyOptional } from '@nestjs/swagger';
import { IntersectionType } from '@nestjs/swagger';
import { PROJECT_USAGE_HISTORY_SORT_FIELDS } from '@attraccess/application-models';
import { PaginationOptionsDto, SortOptionsDto } from '../../types/request';
import { IsDate, IsOptional } from 'class-validator';
import { Transform } from 'class-transformer';

export class GetProjectUsageHistoryQueryDto extends IntersectionType(
  PaginationOptionsDto,
  SortOptionsDto(PROJECT_USAGE_HISTORY_SORT_FIELDS, 'ProjectUsageHistorySortField'),
) {
  @ApiPropertyOptional({
    description: 'Filter history to entries starting after this date (inclusive)',
    type: String,
    format: 'date-time',
  })
  @IsOptional()
  @IsDate()
  @Transform(({ value }) => (value ? new Date(value) : undefined))
  startDate?: Date;

  @ApiPropertyOptional({
    description: 'Filter history to entries starting before this date (inclusive)',
    type: String,
    format: 'date-time',
  })
  @IsOptional()
  @IsDate()
  @Transform(({ value }) => (value ? new Date(value) : undefined))
  endDate?: Date;
}
