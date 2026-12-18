import type { HttpDeviceDefinition } from '@attraccess/application-models';
import { ApiProperty } from '@nestjs/swagger';
import { IsObject } from 'class-validator';
import { DEFINITION } from './definition';
import { SaveCustomDeviceDto } from './save-device.dto';

export class SaveHttpDeviceDto extends SaveCustomDeviceDto {
  @ApiProperty({
    ...DEFINITION,
    description:
      'What the HTTP device is made of (`HttpDeviceDefinition`). A secret value sent as null keeps the stored one, as long as it goes to the same server.',
  })
  @IsObject()
  definition!: Record<string, unknown>;
}

export class HttpDeviceDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty({ ...DEFINITION, description: 'The `HttpDeviceDefinition`. Secret values are always null' })
  definition!: HttpDeviceDefinition;

  @ApiProperty({
    type: String,
    isArray: true,
    description: 'The places of the definition where a secret is stored',
    example: ['connections.0.login.password', 'actions.1.request.headers.0.value'],
  })
  storedSecrets!: string[];

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: Date;

  @ApiProperty({ type: String, format: 'date-time' })
  updatedAt!: Date;
}
