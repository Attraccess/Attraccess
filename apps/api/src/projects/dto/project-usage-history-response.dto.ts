import { ApiProperty, getSchemaPath } from '@nestjs/swagger';
import type { UsageSessionResponse } from '../../resources/usage/dtos/usage-session-response';
import { PaginatedResponse } from '../../types/response';

export class ProjectUsageHistoryResponseDto implements PaginatedResponse<UsageSessionResponse> {
  /** Sessions as the ResourceUsage schema describes them, with their user (a summary), resource and project. */
  @ApiProperty({ type: 'array', items: { $ref: getSchemaPath('ResourceUsage') } })
  data!: UsageSessionResponse[];

  @ApiProperty()
  total!: number;

  @ApiProperty()
  page!: number;

  @ApiProperty()
  limit!: number;

  @ApiProperty({ required: false })
  nextPage?: number;
}
