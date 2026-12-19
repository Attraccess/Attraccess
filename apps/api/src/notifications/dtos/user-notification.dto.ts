import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { PaginatedResponse } from '../../types/response';

/** The state of the open system alert a centre entry belongs to. */
export class UserNotificationAlertDto {
  @ApiProperty({ description: 'The alert key, e.g. `sso.oidc.resync_failed:provider:12`' })
  key!: string;

  @ApiProperty({ type: String, format: 'date-time' })
  firstSeenAt!: Date;

  @ApiProperty({ type: String, format: 'date-time' })
  lastSeenAt!: Date;

  @ApiProperty({ description: 'How often the failure was reported since it was first seen' })
  occurrenceCount!: number;
}

/** One entry of the notification centre. */
export class UserNotificationDto {
  @ApiProperty()
  id!: number;

  @ApiProperty({ description: 'Core category, or `plugin.<pluginName>.<id>` for plugin-declared categories' })
  category!: string;

  @ApiProperty()
  title!: string;

  @ApiProperty()
  body!: string;

  @ApiPropertyOptional({ type: String, nullable: true, description: 'Relative frontend path to open' })
  url!: string | null;

  @ApiProperty({ enum: ['info', 'warning', 'critical'], enumName: 'UserNotificationSeverity' })
  severity!: 'info' | 'warning' | 'critical';

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: Date;

  @ApiProperty({ type: String, format: 'date-time', description: 'Last change, e.g. a reminder of an open alert' })
  updatedAt!: Date;

  @ApiPropertyOptional({ type: String, format: 'date-time', nullable: true })
  readAt!: Date | null;

  @ApiPropertyOptional({ type: String, nullable: true, description: 'Set when the entry belongs to a system alert' })
  alertKey!: string | null;

  @ApiPropertyOptional({
    type: String,
    format: 'date-time',
    nullable: true,
    description: 'When the system alert of this entry was resolved',
  })
  resolvedAt!: Date | null;

  @ApiPropertyOptional({
    type: UserNotificationAlertDto,
    nullable: true,
    description: 'The state of the system alert while it is open',
  })
  alert!: UserNotificationAlertDto | null;
}

export class UserNotificationListDto implements PaginatedResponse<UserNotificationDto> {
  @ApiProperty({ type: UserNotificationDto, isArray: true })
  data!: UserNotificationDto[];

  @ApiProperty()
  total!: number;

  @ApiProperty()
  page!: number;

  @ApiProperty()
  limit!: number;

  @ApiPropertyOptional()
  nextPage?: number;
}

export class UnreadNotificationCountDto {
  @ApiProperty()
  count!: number;
}
