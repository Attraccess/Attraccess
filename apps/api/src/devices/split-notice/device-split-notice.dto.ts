import { ApiProperty } from '@nestjs/swagger';

export class DeviceSplitDto {
  @ApiProperty({ description: 'The name the device had before it was split' })
  name!: string;

  @ApiProperty({
    type: String,
    format: 'uuid',
    nullable: true,
    description: 'The HTTP half, an HTTP device (`/devices/http/:id`); null when the device had no HTTP part',
  })
  httpDeviceId!: string | null;

  @ApiProperty({
    type: String,
    format: 'uuid',
    nullable: true,
    description: 'The MQTT half, an MQTT device (`/devices/mqtt/:id`); null when the device had no MQTT part',
  })
  mqttDeviceId!: string | null;

  @ApiProperty({
    type: String,
    format: 'uuid',
    isArray: true,
    description:
      'More MQTT devices: an MQTT device uses one server, so a device that used several was split by server. Usually empty.',
  })
  otherMqttDeviceIds!: string[];

  @ApiProperty({
    type: Number,
    required: false,
    description:
      'Flow nodes that could not be assigned to one half and stayed with the half that kept the old ID. Left out when there are none.',
  })
  unresolvedNodes?: number;
}

export class DeviceSplitNoticeDto {
  @ApiProperty({ type: DeviceSplitDto, isArray: true })
  splits!: DeviceSplitDto[];
}
