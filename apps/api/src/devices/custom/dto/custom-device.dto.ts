import {
  CUSTOM_DEVICE_KINDS,
  type CustomDeviceDefinition,
  type CustomDeviceKind,
} from '@attraccess/application-models';
import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsObject, IsString, MaxLength } from 'class-validator';

/** The format is `CustomDeviceDefinitionSchema` of `@attraccess/application-models`. */
export const DEFINITION = { type: 'object', additionalProperties: true } as const;

export class SaveCustomDeviceDto {
  /** An empty one is told together with what is wrong with the definition. */
  @ApiProperty({ minLength: 1, maxLength: 200 })
  @IsString()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @MaxLength(200)
  name!: string;

  @ApiProperty({
    ...DEFINITION,
    description:
      'What the device is made of. A secret value sent as null keeps the stored one, as long as it goes to the same server.',
  })
  @IsObject()
  definition!: Record<string, unknown>;
}

export class CustomDeviceDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({
    enum: CUSTOM_DEVICE_KINDS,
    enumName: 'CustomDeviceKind',
    description: 'Decides what the definition may contain; also the key of the provider that offers the device',
  })
  kind!: CustomDeviceKind;

  @ApiProperty()
  name!: string;

  @ApiProperty({ ...DEFINITION, description: 'Secret values are always null' })
  definition!: CustomDeviceDefinition;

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
