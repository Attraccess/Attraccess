import { ApiProperty } from '@nestjs/swagger';
import { RESOURCE_STATUSES, type ResourceStatus } from '../resource-status';

export class ResourceStatusDto {
  @ApiProperty({ description: 'The resource ID', example: 1 })
  resourceId!: number;

  @ApiProperty({
    description:
      'The resource status, ranked maintenance > out_of_order > in_use > free (the same rule as the SCADA feed). ' +
      'Only running maintenance counts. Null when the viewer may not see activity on the resource and neither ' +
      'maintenance nor out_of_order applies; such a viewer sees in_use only while their own session runs.',
    enum: RESOURCE_STATUSES,
    enumName: 'ResourceStatus',
    nullable: true,
    example: 'in_use',
  })
  status!: ResourceStatus | null;

  @ApiProperty({
    description: 'Number of running sessions. Null when the viewer may not see activity on the resource.',
    type: Number,
    nullable: true,
    example: 1,
  })
  activeSessionCount!: number | null;

  @ApiProperty({ description: 'How many sessions may run at the same time (1 for doors)', example: 1 })
  maxParallelSessions!: number;
}
