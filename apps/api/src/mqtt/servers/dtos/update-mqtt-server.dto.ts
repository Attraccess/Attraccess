import { PartialType, ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import {
  MQTT_CLIENT_ID_MODES,
  MQTT_CLIENT_ID_NAME_POSITIONS,
  type MqttClientIdMode,
  type MqttClientIdNamePosition,
} from '@attraccess/application-models';
import { ToBoolean } from '../../../common/request-transformers';
import { MqttServerClientIdDto } from './mqtt-server-client-id.dto';
import { MQTT_SERVER_LIMITS, noControlCharacters, notBlank } from './mqtt-server-text-checks';

/** More API servers than an installation runs; keeps a request small. */
const MAX_CLIENT_IDS_BY_SERVER = 100;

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
    description:
      'The entered client ID: required in the modes shared and with_server_name, not used in the others. Without ' +
      'clientIdMode, a new ID means shared and an empty one automatic.',
    required: false,
    maxLength: MQTT_SERVER_LIMITS.clientId,
  })
  clientId?: string;

  @IsOptional()
  @IsIn(MQTT_CLIENT_ID_MODES)
  @ApiProperty({
    description:
      'How the client ID is chosen. automatic: random per start of an API server; shared: clientId on every server; ' +
      "per_server: from clientIdsByServer, automatic without an entry; with_server_name: clientId and the server's name",
    enum: MQTT_CLIENT_ID_MODES,
    enumName: 'MqttClientIdMode',
    required: false,
  })
  clientIdMode?: MqttClientIdMode;

  @IsOptional()
  @IsIn(MQTT_CLIENT_ID_NAME_POSITIONS)
  @ApiProperty({
    description: "Mode with_server_name: the server's name before or after clientId, joined with a hyphen",
    enum: MQTT_CLIENT_ID_NAME_POSITIONS,
    enumName: 'MqttClientIdNamePosition',
    required: false,
    default: 'after',
  })
  clientIdNamePosition?: MqttClientIdNamePosition;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_CLIENT_IDS_BY_SERVER)
  @ValidateNested({ each: true })
  @Type(() => MqttServerClientIdDto)
  @ApiProperty({
    description: 'Mode per_server: the client ID of each API server. No name and no client ID may appear twice.',
    type: [MqttServerClientIdDto],
    required: false,
    maxItems: MAX_CLIENT_IDS_BY_SERVER,
  })
  clientIdsByServer?: MqttServerClientIdDto[];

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
