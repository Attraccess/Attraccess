import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

/** An open system alert, for a user who can fix it, in their language. */
export class SystemAlertDto {
  @ApiProperty({ description: 'Stable identity, e.g. `sso.oidc.resync_failed:provider:12`' })
  key!: string;

  @ApiProperty({ description: 'The alert type: the key before its first `:`' })
  type!: string;

  @ApiProperty({ enum: ['warning', 'critical'], enumName: 'SystemAlertSeverity' })
  severity!: 'warning' | 'critical';

  @ApiProperty()
  title!: string;

  @ApiProperty()
  body!: string;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    description: 'Relative frontend path of the page that fixes it',
  })
  link!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, description: 'Redacted error detail (status or error code)' })
  detail!: string | null;

  @ApiProperty({ type: String, format: 'date-time' })
  firstSeenAt!: Date;

  @ApiProperty({ type: String, format: 'date-time' })
  lastSeenAt!: Date;

  @ApiProperty()
  occurrenceCount!: number;

  @ApiProperty({ type: String, format: 'date-time' })
  openedAt!: Date;
}
