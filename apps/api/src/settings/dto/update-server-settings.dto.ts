import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUrl,
  Max,
  MaxLength,
  Min,
  registerDecorator,
  ValidateIf,
} from 'class-validator';
import { parseTrustedOrigins } from '../../common/security/trusted-origins';
import { parseStaticClients } from '../../mcp/mcp-oauth-rules';
import { isValidTrustProxyValue } from '../../trust-proxy';
import { MAX_UPLOAD_LIMIT_BYTES } from '../server-settings';

const MINUTE_MS = 60_000;
/** Browsers cap a cookie at 400 days. */
const MAX_COOKIE_AGE_MS = 400 * 24 * 60 * MINUTE_MS;

const isSent = (_object: object, value: unknown) => value !== undefined;

/** Accepts the value when `problem` finds none; otherwise its text is the error message. */
function Satisfies(problem: (value: unknown) => string | null): PropertyDecorator {
  return (target, propertyName) =>
    registerDecorator({
      name: 'satisfies',
      target: target.constructor,
      propertyName: String(propertyName),
      validator: {
        validate: (value: unknown) => problem(value) === null,
        defaultMessage: (args) => problem(args?.value) ?? 'invalid value',
      },
    });
}

function trustProxyProblem(value: unknown): string | null {
  return typeof value === 'string' && isValidTrustProxyValue(value)
    ? null
    : 'trustProxy must be a hop count, true, false, or a comma-separated list of addresses, networks and the presets ' +
        'loopback, linklocal and uniquelocal';
}

function trustedOriginsProblem(value: unknown): string | null {
  const invalid: string[] = [];
  if (Array.isArray(value)) parseTrustedOrigins(value.map(String), (entry) => invalid.push(entry));
  return invalid.length > 0 ? `trustedOrigins must be exact origins such as https://app.example.com` : null;
}

function mcpClientsProblem(value: unknown): string | null {
  try {
    parseStaticClients(String(value));
    return null;
  } catch (error) {
    return (error as Error).message;
  }
}

/** Raw JSON value: the global pipe converts implicitly, which would turn the string "false" into true. */
const Uncoerced = () =>
  Transform(({ obj, key }: { obj: Record<string, unknown>; key: string }) => obj[key], { toClassOnly: true });

export class UpdateServerSettingsDto {
  @IsOptional()
  @IsUrl({ require_tld: false, require_protocol: true, protocols: ['http', 'https'] })
  @ApiPropertyOptional({
    type: String,
    nullable: true,
    description: 'Address of the web interface when it is not served from the application URL. Null clears it.',
  })
  frontendUrl?: string | null;

  @ValidateIf(isSent)
  @IsArray()
  @ArrayMaxSize(100)
  @IsString({ each: true })
  @Satisfies(trustedOriginsProblem)
  @ApiPropertyOptional({
    type: [String],
    description: 'Further websites (exact origins) that may use this API with a signed-in browser.',
  })
  trustedOrigins?: string[];

  @ValidateIf(isSent)
  @MaxLength(4096)
  @Satisfies(trustProxyProblem)
  @ApiPropertyOptional({
    description:
      'The reverse proxies whose X-Forwarded-* headers are believed. Trusting too much lets clients forge their address.',
  })
  trustProxy?: string;

  @ValidateIf(isSent)
  @IsInt()
  @Min(5 * MINUTE_MS)
  @Max(MAX_COOKIE_AGE_MS)
  @ApiPropertyOptional({
    description: 'How long a browser keeps the sign-in cookie, in milliseconds. Applies to new sign-ins.',
    minimum: 5 * MINUTE_MS,
    maximum: MAX_COOKIE_AGE_MS,
  })
  sessionCookieMaxAgeMs?: number;

  @ValidateIf(isSent)
  @IsInt()
  @Min(1024)
  @Max(MAX_UPLOAD_LIMIT_BYTES)
  @ApiPropertyOptional({
    description: 'Largest accepted image upload in bytes.',
    minimum: 1024,
    maximum: MAX_UPLOAD_LIMIT_BYTES,
  })
  maxFileSizeBytes?: number;

  @ValidateIf(isSent)
  @IsNumber()
  @Min(0)
  @Max(365)
  @ApiPropertyOptional({
    description: 'How many days browsers may keep uploaded resource images.',
    minimum: 0,
    maximum: 365,
  })
  imageCacheMaxAgeDays?: number;

  @ValidateIf(isSent)
  @IsString()
  @MaxLength(65536)
  @Satisfies(mcpClientsProblem)
  @ApiPropertyOptional({
    description: 'Pre-registered MCP OAuth clients: a JSON array of { client_id, client_name?, redirect_uris }.',
  })
  mcpOauthClients?: string;

  @ValidateIf(isSent)
  @Uncoerced()
  @IsBoolean()
  @ApiPropertyOptional({ description: 'Whether this installation connects to the license server.' })
  licenseServerEnabled?: boolean;

  @ValidateIf(isSent)
  @Uncoerced()
  @IsBoolean()
  @ApiPropertyOptional({ description: 'Whether the daily telemetry report is sent.' })
  telemetryEnabled?: boolean;
}
