import { PartialType, ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { ToBoolean } from '../../../common/request-transformers';

/** Limits of the text fields; the columns are unbounded `text`, saved values are only checked when sent again. */
export const MQTT_SERVER_LIMITS = {
  name: 255,
  host: 255,
  username: 255,
  password: 1024,
  clientId: 255,
  tlsServername: 255,
  caCert: 65_536,
} as const;

/**
 * No ASCII control characters: a CONNECT sent to a port of another protocol (Valkey, SMTP) could otherwise carry a
 * line break and an inline command of that protocol.
 */
// eslint-disable-next-line no-control-regex -- refusing control characters is the point
const NO_CONTROL_CHARACTERS = /^[^\x00-\x1f\x7f]*$/;
const noControlCharacters = (field: string) =>
  Matches(NO_CONTROL_CHARACTERS, { message: `${field} must not contain control characters (such as line breaks)` });
/** Something besides spaces. */
const notBlank = (field: string) => Matches(/\S/, { message: `${field} must not be blank` });

/**
 * DTO for creating a new MQTT server
 */
export class CreateMqttServerDto {
  @IsString()
  @IsNotEmpty()
  @notBlank('name')
  @MaxLength(MQTT_SERVER_LIMITS.name)
  @ApiProperty({ description: 'Friendly name for the MQTT server', maxLength: MQTT_SERVER_LIMITS.name })
  name!: string;

  @IsString()
  @IsNotEmpty()
  @notBlank('host')
  @MaxLength(MQTT_SERVER_LIMITS.host)
  @ApiProperty({
    description: 'Hostname or IP address of the MQTT server (an IPv6 address in brackets)',
    maxLength: MQTT_SERVER_LIMITS.host,
  })
  host!: string;

  @IsInt()
  @Min(1)
  @Max(65535)
  @ApiProperty({
    description: 'Port number of the MQTT server (1-65535)',
    type: 'integer',
    minimum: 1,
    maximum: 65535,
    example: 1883,
  })
  port!: number;

  @IsString()
  @IsOptional()
  @MaxLength(MQTT_SERVER_LIMITS.username)
  @noControlCharacters('username')
  @ApiProperty({
    description: 'Optional username for authentication',
    required: false,
    maxLength: MQTT_SERVER_LIMITS.username,
  })
  username?: string;

  @IsString()
  @IsOptional()
  @MaxLength(MQTT_SERVER_LIMITS.password)
  @noControlCharacters('password')
  @ApiProperty({
    description: 'Optional password for authentication',
    required: false,
    maxLength: MQTT_SERVER_LIMITS.password,
  })
  password?: string;

  @IsString()
  @IsOptional()
  @MaxLength(MQTT_SERVER_LIMITS.clientId)
  @noControlCharacters('clientId')
  @ApiProperty({
    description: 'Optional client ID for MQTT connection',
    required: false,
    maxLength: MQTT_SERVER_LIMITS.clientId,
  })
  clientId?: string;

  @IsBoolean()
  @ToBoolean()
  @IsOptional()
  @ApiProperty({
    description: 'Whether to use TLS/SSL for the connection',
    required: false,
    default: false,
  })
  useTls?: boolean;

  @IsString()
  @IsOptional()
  @MaxLength(MQTT_SERVER_LIMITS.caCert)
  @ApiProperty({
    description: 'PEM-encoded CA certificate used to verify the broker (for private/self-signed CAs)',
    required: false,
    maxLength: MQTT_SERVER_LIMITS.caCert,
  })
  caCert?: string;

  @IsBoolean()
  @ToBoolean()
  @IsOptional()
  @ApiProperty({
    description: 'Skip TLS certificate verification for this server. Unsafe - only for trusted networks.',
    required: false,
    default: false,
  })
  tlsInsecure?: boolean;

  @IsString()
  @IsOptional()
  @MaxLength(MQTT_SERVER_LIMITS.tlsServername)
  @ApiProperty({
    description: 'TLS SNI/hostname to verify against, for brokers reached by IP',
    required: false,
    maxLength: MQTT_SERVER_LIMITS.tlsServername,
  })
  tlsServername?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @IsIn([0, 1, 2])
  @ApiProperty({
    description: 'Default publish QoS (0, 1, or 2)',
    required: false,
    example: 0,
  })
  defaultPublishQos?: number;

  @IsOptional()
  @ToBoolean()
  @IsBoolean()
  @ApiProperty({
    description: 'Default publish retain flag',
    required: false,
    example: false,
  })
  defaultPublishRetain?: boolean;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @IsIn([0, 1, 2])
  @ApiProperty({
    description: 'Default subscribe QoS (0, 1, or 2)',
    required: false,
    example: 0,
  })
  defaultSubscribeQos?: number;
}

/**
 * DTO for updating an existing MQTT server
 * Extends CreateMqttServerDto but makes all properties optional
 */
export class UpdateMqttServerDto extends PartialType(CreateMqttServerDto) {}
