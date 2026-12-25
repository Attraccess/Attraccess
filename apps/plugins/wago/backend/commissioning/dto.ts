// Request bodies of the commissioning endpoints. Consent and credential presence are checked where the action is known;
// these classes check the types. Passwords arrive exactly as typed.
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  Min,
  ValidateNested,
} from 'class-validator';
import { exceptionNames, managementModes, type ManagementException, type ManagementMode } from '../management/model';
import { trustMethods, type TrustMethod } from './model';

export class WagoTemporarySshDto {
  @ApiPropertyOptional({ type: String })
  @IsOptional()
  @IsString()
  username?: string;

  @ApiPropertyOptional({ type: String })
  @IsOptional()
  @IsString()
  password?: string;
}

class WagoSshActionDto {
  @ApiPropertyOptional({ type: WagoTemporarySshDto })
  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => WagoTemporarySshDto)
  temporarySsh?: { username: string; password: string };
}

/** Install, recover and enrollment restart. */
export class WagoCommissioningAttemptDto extends WagoSshActionDto {
  @ApiPropertyOptional({ type: Boolean })
  @IsOptional()
  @IsBoolean()
  confirmInstall?: boolean;
}

export class WagoManagementActionDto extends WagoSshActionDto {
  @ApiPropertyOptional({ type: String, enum: managementModes })
  @IsOptional()
  @IsIn(managementModes)
  mode?: ManagementMode;

  @ApiPropertyOptional({ type: [String], enum: exceptionNames })
  @IsOptional()
  @IsArray()
  @IsIn(exceptionNames, { each: true })
  exceptions?: ManagementException[];

  @ApiPropertyOptional({ type: String })
  @IsOptional()
  @IsString()
  reviewToken?: string;

  @ApiPropertyOptional({ type: Boolean })
  @IsOptional()
  @IsBoolean()
  confirm?: boolean;
}

export class WagoPlatformActionDto extends WagoSshActionDto {
  @ApiPropertyOptional({ type: Boolean })
  @IsOptional()
  @IsBoolean()
  reviewedDockerActivation?: boolean;
}

export class WagoConfirmHostKeyDto {
  @ApiProperty({ type: String })
  @IsString()
  @IsNotEmpty({ message: 'SSH host-key fingerprint is required' })
  hostKeyFingerprint!: string;

  @ApiPropertyOptional({ type: String, enum: trustMethods })
  @IsOptional()
  @IsIn(trustMethods)
  trustMethod?: TrustMethod;

  @ApiPropertyOptional({ type: Boolean })
  @IsOptional()
  @IsBoolean()
  physicalIdentityConfirmed?: boolean;
}

export class WagoCreateSessionDto {
  @ApiProperty({ type: Number })
  @IsInt({ message: 'MQTT server is required' })
  @Min(1, { message: 'MQTT server is required' })
  mqttServerId!: number;

  @ApiProperty({ type: String })
  @IsString({ message: 'controller name is required' })
  @Matches(/\S/, { message: 'controller name is required' })
  name!: string;

  @ApiPropertyOptional({ type: String })
  @IsOptional()
  @IsString()
  targetHost?: string;
}
