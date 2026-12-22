import { ApiProperty } from '@nestjs/swagger';

/** How this installation is reached and what it does by itself. Saved values apply without a restart. */
export class ServerSettingsDto {
  @ApiProperty({
    type: String,
    nullable: true,
    description: 'Address of the web interface when it is not served from the application URL.',
    example: 'https://app.example.com',
  })
  frontendUrl!: string | null;

  @ApiProperty({
    description: 'Further websites (exact origins) that may use this API with a signed-in browser.',
    type: [String],
    example: ['https://intranet.example.com'],
  })
  trustedOrigins!: string[];

  @ApiProperty({
    description:
      'The reverse proxies whose X-Forwarded-* headers are believed: a hop count, true or false, or a comma-separated ' +
      'list of addresses, networks and the presets loopback, linklocal and uniquelocal. Empty trusts none.',
    example: '1',
  })
  trustProxy!: string;

  @ApiProperty({ description: 'How long a browser keeps the sign-in cookie, in milliseconds.', example: 604800000 })
  sessionCookieMaxAgeMs!: number;

  @ApiProperty({ description: 'Largest accepted image upload in bytes.', example: 10485760 })
  maxFileSizeBytes!: number;

  @ApiProperty({ description: 'How many days browsers may keep uploaded resource images.', example: 7 })
  imageCacheMaxAgeDays!: number;

  @ApiProperty({
    description:
      'Pre-registered MCP OAuth clients: a JSON array of { client_id, client_name?, redirect_uris }. Empty for none.',
    example: '',
  })
  mcpOauthClients!: string;

  @ApiProperty({
    type: Boolean,
    nullable: true,
    description:
      'Whether this installation connects to the license server. Null while nobody has decided (first-time setup): no ' +
      'request is made.',
  })
  licenseServerEnabled!: boolean | null;

  @ApiProperty({
    type: Boolean,
    nullable: true,
    description: 'Whether the daily telemetry report is sent. Needs the license server connection.',
  })
  telemetryEnabled!: boolean | null;
}
