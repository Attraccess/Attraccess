import type { MqttDeviceDefinition } from '@attraccess/application-models';
import type { DeviceText } from '@attraccess/plugins-backend-sdk';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import { DeviceTextDto } from '../../directory/device-model.dto';
import { DevicePictureDto } from '../../pictures/device-picture.dto';
import { DEFINITION } from './definition';

export const DEFAULT_PREFIX = 'homeassistant';

/** Every MQTT server is searched. */
export class DiscoverMqttDevicesDto {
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
  @ApiProperty({
    description:
      'Unique in the list, also across servers: `<serverId>:<id of the device>`. The definition stores the id of the device alone as its own `discoveryId`.',
    example: '1:DC4F22',
  })
  discoveryId!: string;

  @ApiProperty({ type: 'integer', description: 'The MQTT server it was found on; the definition uses it' })
  serverId!: number;

  @ApiProperty({ description: 'The name of that server' })
  serverName!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty({
    ...DEFINITION,
    nullable: true,
    description: 'Ready to be sent to `POST /devices/mqtt`; null when nothing of the device is supported',
  })
  definition!: MqttDeviceDefinition | null;

  @ApiProperty({ type: UnsupportedEntityDto, isArray: true, description: 'What was not taken over' })
  unsupported!: UnsupportedEntityDto[];

  @ApiProperty({ type: DeviceTextDto, isArray: true, description: 'What works differently from the announcement' })
  notes!: DeviceText[];

  @ApiProperty({ type: AddedDeviceDto, isArray: true, description: 'Devices that were already made from it' })
  alreadyAdded!: AddedDeviceDto[];

  @ApiProperty({ type: DevicePictureDto })
  picture!: DevicePictureDto;
}

export class DiscoveredServerDto {
  @ApiProperty({ type: 'integer' })
  id!: number;

  @ApiProperty()
  name!: string;

  @ApiProperty({
    type: String,
    nullable: true,
    description:
      'Why this server could not be searched, a code of `CUSTOM_DEVICE_REASONS`: `broker_disconnected` or `search_failed`; null when it was',
  })
  problem!: string | null;
}

export class DiscoveredDevicesDto {
  @ApiProperty({
    type: DiscoveredDeviceDto,
    isArray: true,
    description: 'The devices of every server that could be searched. A device found on two servers is listed twice.',
  })
  devices!: DiscoveredDeviceDto[];

  @ApiProperty({ type: DiscoveredServerDto, isArray: true, description: 'Every MQTT server and how its search went' })
  servers!: DiscoveredServerDto[];

  @ApiProperty({
    type: String,
    nullable: true,
    description:
      'Why nothing could be searched at all, a code of `CUSTOM_DEVICE_REASONS`: `no_mqtt_servers`, or the problem every server has',
  })
  reason!: string | null;
}
