// Request bodies of the setup endpoints, checked by the host's global ValidationPipe.
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsInt, IsNotEmpty, IsOptional, IsString, Matches, MaxLength, Min } from 'class-validator';

export class WagoSetupLoginDto {
  @ApiProperty({ type: String })
  @IsString()
  @MaxLength(15)
  address!: string;

  @ApiPropertyOptional({ type: String })
  @IsOptional()
  @IsString()
  @Matches(/^[a-z_][a-z0-9_.-]{0,31}$/i)
  username?: string;

  @ApiPropertyOptional({ type: String })
  @IsOptional()
  @IsString()
  @MaxLength(256)
  @Matches(/^[^\r\n\0]*$/)
  password?: string;

  @ApiPropertyOptional({ type: Number, description: 'The only configured MQTT server, used without a WAGO default' })
  @IsOptional()
  @IsInt()
  @Min(1)
  mqttServerId?: number;

  @ApiPropertyOptional({ type: Number, description: 'A registered controller that is set up again' })
  @IsOptional()
  @IsInt()
  @Min(1)
  controllerId?: number;
}

export class WagoSetupStartDto extends WagoSetupLoginDto {
  @ApiProperty({ type: String })
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  @Matches(/\S/)
  name!: string;
}
