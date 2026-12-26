// Request bodies of the Zigbee2MQTT endpoints. The host's global ValidationPipe checks them; rules that need the stored
// connections or a broker live in the services.
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsArray, IsBoolean, IsInt, IsOptional, IsString, Min } from 'class-validator';

const SERVER_ID = 'mqttServerId must be the id of an MQTT server';

export class BridgeDto {
  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  name?: string | null;

  @ApiProperty({ type: Number })
  @IsInt({ message: SERVER_ID })
  @Min(1, { message: SERVER_ID })
  mqttServerId!: number;

  @ApiProperty({ type: String })
  @IsString({ message: 'baseTopic is required' })
  baseTopic!: string;
}

export class DiscoveryDto {
  @ApiPropertyOptional({ type: Number, isArray: true })
  @IsOptional()
  @IsArray()
  serverIds?: unknown[];
}

export class SettingsDto {
  @ApiProperty({ type: Boolean })
  @IsBoolean({ message: 'pictures is required' })
  pictures!: boolean;
}
