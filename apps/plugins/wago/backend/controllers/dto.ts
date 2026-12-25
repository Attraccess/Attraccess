// Request bodies of the controller and settings endpoints, checked by the host's global ValidationPipe. Rules that need
// stored state or the domain (hashes, broker lookups, consent) stay in the controller and services. Endpoints that
// refuse unknown keys (credential rotation and completion, recovery, manual revocation, manual command, network change)
// have no class here: the pipe would strip the keys before the handler could refuse them.
import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsInt, IsOptional, IsString, Min, ValidateIf } from 'class-validator';

export class WagoClaimDto {
  @ApiPropertyOptional({ type: String })
  @IsOptional()
  @IsString()
  name?: string;

  @ApiPropertyOptional({ type: String })
  @IsOptional()
  @IsString()
  verifier?: string;

  @ApiPropertyOptional({ type: Number })
  @IsOptional()
  @IsInt()
  @Min(1)
  mqttServerId?: number;
}

export class WagoSettingsDto {
  @ApiPropertyOptional({ type: Number, nullable: true, description: 'Null removes the default' })
  @IsOptional()
  @IsInt()
  @Min(1)
  defaultMqttServerId?: number | null;

  @ApiPropertyOptional({ type: String })
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  operationalPrefix?: string;
}
