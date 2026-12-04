import { LIST_SORT_DIRECTIONS, type ListSort, type ListSortDirection } from '@attraccess/application-models';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsIn, IsInt, IsNumber, IsOptional, IsPositive, Min } from 'class-validator';
import { z } from 'zod';

export const PaginationOptionsSchema = z.object({
  page: z.number().min(1).default(1),
  limit: z.number().min(1).max(100).default(10),
});

export type PaginationOptions = z.infer<typeof PaginationOptionsSchema>;

export class PaginationOptionsDto implements PaginationOptions {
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
    description: 'The number of items per page',
    example: 10,
    required: false,
    type: Number,
  })
  @IsOptional()
  @IsPositive()
  @IsInt()
  @IsNumber()
  @Min(1)
  @Transform(({ value }) => (typeof value === 'string' ? Number(value) : value))
  limit = 10;
}

/**
 * A query DTO class with `sortBy` (one of `fields`, a per-endpoint whitelist) and `sortDirection` (`asc` | `desc`).
 * Any other value is rejected with 400. Without `sortBy` the endpoint keeps its default order; the store adds the
 * id as a tie-breaker (`applyListSort`). `enumName` names the field enum in the OpenAPI spec, e.g. `UserSortField`.
 * Extend it, or combine it with other DTOs through `IntersectionType`.
 *
 * @example class ListThingsQueryDto extends IntersectionType(PaginationOptionsDto, SortOptionsDto(['name'], 'ThingSortField')) {}
 */
export function SortOptionsDto<const TField extends string>(fields: readonly TField[], enumName: string) {
  class SortOptions implements ListSort<TField> {
    @ApiPropertyOptional({
      description: 'The field to sort by; without it the list keeps its default order',
      enum: fields,
      enumName,
    })
    @IsOptional()
    @IsIn(fields)
    sortBy?: TField;

    @ApiPropertyOptional({
      description: 'The sort direction; ascending when omitted',
      enum: LIST_SORT_DIRECTIONS,
      enumName: 'SortDirection',
    })
    @IsOptional()
    @IsIn(LIST_SORT_DIRECTIONS)
    sortDirection?: ListSortDirection;
  }
  return SortOptions;
}
