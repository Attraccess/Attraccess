// Request bodies of the Shelly endpoints. The host's global ValidationPipe checks them; rules that need the device's
// current state live in the controller and in mqtt/validation.ts.
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsDefined,
  IsIn,
  IsInt,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import type { MqttTls } from '../communication/mqtt-api.service';
import type { FirmwareStage } from '../firmware/service.service';
import { MAX_PASSWORD_LENGTH } from './limits';

const NOT_BLANK = /\S/;
const TLS_VALUES: MqttTls[] = ['off', 'verify', 'insecure'];
const FIRMWARE_STAGES: FirmwareStage[] = ['stable', 'beta'];

export class AddShellyDeviceDto {
  @ApiProperty({ type: String })
  @IsString()
  @Matches(NOT_BLANK, { message: 'ipAddress is required' })
  ipAddress!: string;

  @ApiPropertyOptional({ type: String })
  @IsOptional()
  @IsString()
  name?: string;

  /** Optional admin password of a protected device; verified against the device before it is stored. */
  @ApiPropertyOptional({ type: String, maxLength: MAX_PASSWORD_LENGTH })
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @Matches(NOT_BLANK, { message: 'adminPassword is required' })
  @MaxLength(MAX_PASSWORD_LENGTH)
  adminPassword?: string;
}

/** A non-blank password: the body of storing a device's password and of setting a new one. */
export class ShellyPasswordDto {
  @ApiProperty({ type: String, maxLength: MAX_PASSWORD_LENGTH })
  @IsString()
  @Matches(NOT_BLANK, { message: 'password is required' })
  @MaxLength(MAX_PASSWORD_LENGTH)
  password!: string;
}

export class ShellyDiscoveryDto {
  /** Subnet to scan, e.g. `192.168.1.0/24`. Omitted: the host's own networks. */
  @ApiPropertyOptional({ type: String })
  @IsOptional()
  @IsString()
  cidr?: string;
}

export class ShellyFirmwareUpdateDto {
  @ApiPropertyOptional({ type: String, enum: FIRMWARE_STAGES })
  @IsOptional()
  @IsIn(FIRMWARE_STAGES, { message: 'stage must be "stable" or "beta"' })
  stage?: FirmwareStage;
}

/** Manual credentials, or `provision` to have a broker user created on the MQTT server `mqttServerId`. */
export class ShellyMqttCredentialsDto {
  @ApiProperty({ type: String, enum: ['manual', 'provision'] })
  @IsIn(['manual', 'provision'], { message: 'mode must be "manual" or "provision"' })
  mode!: 'manual' | 'provision';

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  username?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  password?: string | null;

  @ApiPropertyOptional({ type: Number })
  @ValidateIf((credentials: ShellyMqttCredentialsDto) => credentials.mode === 'provision')
  @IsInt({ message: 'mqttServerId must be the id of an MQTT server' })
  @Min(1, { message: 'mqttServerId must be the id of an MQTT server' })
  mqttServerId?: number;
}

/** PUT devices/:id/mqtt. Host and port are only checked when MQTT is being switched on. */
export class ShellyMqttConfigDto {
  @ApiProperty({ type: Boolean })
  @IsBoolean()
  enabled!: boolean;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  host?: string | null;

  @ApiPropertyOptional({ type: Number, nullable: true })
  @IsOptional()
  @IsNumber({}, { message: 'port must be a whole number from 1 to 65535' })
  port?: number | null;

  @ApiPropertyOptional({ type: String, enum: TLS_VALUES, nullable: true })
  @IsOptional()
  @IsIn(TLS_VALUES, { message: 'tls must be "off", "verify" or "insecure"' })
  tls?: MqttTls | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  clientId?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  topicPrefix?: string | null;

  @ApiProperty({ type: ShellyMqttCredentialsDto })
  @IsDefined()
  @IsObject({ message: 'credentials must be an object' })
  @ValidateNested()
  @Type(() => ShellyMqttCredentialsDto)
  credentials!: ShellyMqttCredentialsDto;
}
