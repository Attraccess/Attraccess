import type { MqttDeviceDefinition } from '@attraccess/application-models';
import { ApiProperty } from '@nestjs/swagger';
import { IsObject } from 'class-validator';
import { DEFINITION } from './definition';
import { SaveCustomDeviceDto } from './save-device.dto';

export class SaveMqttDeviceDto extends SaveCustomDeviceDto {
  @ApiProperty({
    ...DEFINITION,
    description: 'What the MQTT device is made of (`MqttDeviceDefinition`), on one MQTT server (`serverId`).',
  })
  @IsObject()
  definition!: Record<string, unknown>;
}

export class MqttDeviceDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty({ ...DEFINITION, description: 'The `MqttDeviceDefinition`' })
  definition!: MqttDeviceDefinition;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: Date;

  @ApiProperty({ type: String, format: 'date-time' })
  updatedAt!: Date;
}
