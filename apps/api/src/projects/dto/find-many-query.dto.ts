import { ApiProperty } from '@nestjs/swagger';
import { IsOptional, IsPositive, IsInt, IsNumber, IsString, Min, Max, MaxLength } from 'class-validator';
import { Transform, Type } from 'class-transformer';
import { PROJECT_SORT_FIELDS } from '@attraccess/application-models';
import { ToBoolean } from '../../common/request-transformers';
import { SortOptionsDto } from '../../types/request';

export class FindManyProjectsQueryDto extends SortOptionsDto(PROJECT_SORT_FIELDS, 'ProjectSortField') {
  @ApiProperty({
    description: 'The page number to retrieve',
    example: 1,
    required: false,
    type: Number,
  })
  @IsOptional()
  @IsPositive()
  @IsInt()
  @IsNumber()
  @Min(1)
  @Transform(({ value }) => (typeof value === 'string' ? Number(value) : value))
  page = 1;

  @ApiProperty({
    description: 'The number of items per page to retrieve',
    example: 10,
    required: false,
    type: Number,
  })
  @IsOptional()
  @IsPositive()
  @IsInt()
  @IsNumber()
  @Min(1)
  @Max(100)
  @Transform(({ value }) => (typeof value === 'string' ? Number(value) : value))
  limit = 10;

  @ApiProperty({
    description: 'Include archived projects (already finished)',
    example: false,
    required: false,
    type: Boolean,
    default: false,
  })
  @IsOptional()
  @ToBoolean()
  @Type(() => Boolean)
  includeArchived?: boolean = false;

  @ApiProperty({
    description: 'Only return projects whose name contains this text (case-insensitive)',
    example: 'laser',
    required: false,
    type: String,
  })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;
}
