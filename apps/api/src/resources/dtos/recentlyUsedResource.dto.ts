import { ApiProperty } from '@nestjs/swagger';
import { Resource } from './resource.dto';

export class RecentlyUsedResourceDto {
  @ApiProperty({
    type: () => Resource,
    description: 'The resource, as in the resource list. It carries no sessions and no introductions.',
  })
  resource!: Resource;

  @ApiProperty({
    type: String,
    format: 'date-time',
    description: 'When the user last started a session on, or used the door of, this resource.',
  })
  lastUsedAt!: Date;

  @ApiProperty({
    type: Boolean,
    description:
      'The user may start this machine on their own right now: the resource page would offer them the start. ' +
      'A display hint only; the start request is checked again.',
  })
  canStart!: boolean;

  @ApiProperty({ type: Boolean, description: 'The user has a running session of their own on this machine.' })
  inUseByMe!: boolean;
}
