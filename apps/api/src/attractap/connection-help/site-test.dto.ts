import { ApiProperty } from '@nestjs/swagger';

export const SITE_TEST_CHECKS = ['address', 'reachable', 'certificate', 'websocket'] as const;
export type SiteTestCheckName = (typeof SITE_TEST_CHECKS)[number];

/** `not_tested`: the server could not find out from where it runs, which says nothing about the reader's network. */
export const SITE_TEST_STATUSES = ['ok', 'failed', 'not_tested', 'skipped'] as const;
export type SiteTestStatus = (typeof SITE_TEST_STATUSES)[number];

/** Why a reader cannot connect, as in the firmware (src/connection_help/cause.hpp) and the documentation's anchors. */
export const CONNECTION_CAUSES = [
  'address',
  'unreachable',
  'proxy-websocket',
  'server-down',
  'ssl-mismatch',
  'certificate',
  'session-failed',
] as const;
export type ConnectionCause = (typeof CONNECTION_CAUSES)[number];

/** What a check found out, in more detail than the cause. */
export const SITE_TEST_FINDINGS = [
  'loopback',
  'dns_failed',
  'no_answer',
  'plain_http',
  'tls_failed',
  'expired',
  'not_yet_valid',
  'wrong_name',
  'self_signed',
  'incomplete_chain',
  'unknown_authority',
  'not_trusted_by_reader',
  'redirect_to_https',
  'https_port',
  'server_down',
  'not_forwarded',
  'other_server',
  'no_subprotocol',
] as const;
export type SiteTestFinding = (typeof SITE_TEST_FINDINGS)[number];

export class ReaderSiteTestCheckDto {
  @ApiProperty({ enum: SITE_TEST_CHECKS, enumName: 'ReaderSiteTestCheckName' })
  check: SiteTestCheckName;

  @ApiProperty({ enum: SITE_TEST_STATUSES, enumName: 'ReaderSiteTestStatus' })
  status: SiteTestStatus;

  @ApiProperty({ enum: SITE_TEST_FINDINGS, enumName: 'ReaderSiteTestFinding', nullable: true })
  finding: SiteTestFinding | null;

  @ApiProperty({ type: 'integer', nullable: true, description: 'The HTTP answer to the WebSocket request' })
  httpStatus: number | null;
}

export class ReaderSiteTestDto {
  @ApiProperty({ description: 'The version of this server, for support' })
  version: string;

  @ApiProperty({
    type: 'string',
    nullable: true,
    description: 'The configured Application URL; nothing else is tested',
  })
  applicationUrl: string | null;

  @ApiProperty({
    enum: CONNECTION_CAUSES,
    enumName: 'ReaderConnectionCause',
    nullable: true,
    description: 'Why readers cannot connect to the Application URL; null when no fault was found',
  })
  cause: ConnectionCause | null;

  @ApiProperty({ type: [ReaderSiteTestCheckDto] })
  checks: ReaderSiteTestCheckDto[];
}
