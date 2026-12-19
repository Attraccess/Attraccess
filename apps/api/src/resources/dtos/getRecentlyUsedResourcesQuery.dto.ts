import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, Max, Min } from 'class-validator';

export const RECENTLY_USED_DEFAULT_LIMIT = 7;
export const RECENTLY_USED_MAX_LIMIT = 20;

export class GetRecentlyUsedResourcesQueryDto {
  @ApiProperty({
    description: 'How many resources to return',
    required: false,
    type: Number,
    default: RECENTLY_USED_DEFAULT_LIMIT,
    minimum: 1,
    maximum: RECENTLY_USED_MAX_LIMIT,
  })
  @IsInt()
  @Min(1)
  @Max(RECENTLY_USED_MAX_LIMIT)
  @IsOptional()
  @Type(() => Number)
  limit: number = RECENTLY_USED_DEFAULT_LIMIT;
}
