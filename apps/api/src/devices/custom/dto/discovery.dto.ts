import type { CustomDeviceDefinition } from '@attraccess/application-models';
import type { DeviceText } from '@attraccess/plugins-backend-sdk';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsInt, IsOptional, IsPositive, IsString, Matches, MaxLength } from 'class-validator';
import { DeviceTextDto } from '../../directory/device-model.dto';
import { DEFINITION } from './custom-device.dto';

export const DEFAULT_PREFIX = 'homeassistant';

export class DiscoverCustomDevicesDto {
  @ApiProperty({ type: 'integer', description: 'The MQTT server to listen on' })
  @IsInt()
  @IsPositive()
  serverId!: number;

  @ApiPropertyOptional({ default: DEFAULT_PREFIX, description: 'The topic under which devices announce themselves' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  @Matches(/^[^+#\0/]+(\/[^+#\0/]+)*$/, { message: 'prefix must be a topic without + and #' })
  prefix?: string;

  @ApiPropertyOptional({ enum: ['en', 'de'], default: 'en', description: 'The language of the names that are made up' })
  @IsOptional()
  @IsIn(['en', 'de'])
  language?: 'en' | 'de';
}

export class UnsupportedEntityDto {
  @ApiProperty()
  name!: string;

  @ApiProperty({ description: 'The kind in Home Assistant', example: 'climate' })
  component!: string;

  @ApiProperty({ type: DeviceTextDto })
  reason!: DeviceText;
}

export class AddedDeviceDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  name!: string;
}

export class DiscoveredDeviceDto {
  @ApiProperty({ description: 'Stored in the definition as `discoveryId`' })
  discoveryId!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty({ type: String, nullable: true, description: 'Maker and product' })
  model!: string | null;

  @ApiProperty({
    ...DEFINITION,
    nullable: true,
    description: 'Ready to be sent to `POST /devices/custom`; null when nothing of the device is supported',
  })
  definition!: CustomDeviceDefinition | null;

  @ApiProperty({ type: UnsupportedEntityDto, isArray: true, description: 'What was not taken over' })
  unsupported!: UnsupportedEntityDto[];

  @ApiProperty({ type: DeviceTextDto, isArray: true, description: 'What works differently from the announcement' })
  notes!: DeviceText[];

  @ApiProperty({ type: AddedDeviceDto, isArray: true, description: 'Devices that were already made from it' })
  alreadyAdded!: AddedDeviceDto[];
}

export class DiscoveredDevicesDto {
  @ApiProperty({ type: DiscoveredDeviceDto, isArray: true })
  devices!: DiscoveredDeviceDto[];

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'Why nothing could be searched, a code of `CUSTOM_DEVICE_REASONS`: `broker_disconnected`',
  })
  reason!: string | null;
}
