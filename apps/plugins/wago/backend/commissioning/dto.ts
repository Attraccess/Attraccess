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
import { exceptionNames, type ManagementException, type ManagementMode } from '../management/model';

const MANAGEMENT_MODES: ManagementMode[] = ['key_only', 'baseline'];
const TRUST_METHODS = ['trusted_inventory', 'isolated_service_connection'] as const;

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
  @ApiPropertyOptional({ type: String, enum: MANAGEMENT_MODES })
  @IsOptional()
  @IsIn(MANAGEMENT_MODES)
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

  @ApiPropertyOptional({ type: String, enum: TRUST_METHODS })
  @IsOptional()
  @IsIn(TRUST_METHODS)
  trustMethod?: (typeof TRUST_METHODS)[number];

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
