import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsString, MaxLength } from 'class-validator';

/** What an administrator sends to define an HTTP or an MQTT device; each kind adds its `definition`. */
// inheritance: HTTP and MQTT devices share one lifecycle (the name); the generic base keeps their data models apart, as the kinds differ only in their definition type.
export abstract class SaveCustomDeviceDto {
  /** An empty one is told together with what is wrong with the definition. */
  @ApiProperty({ minLength: 1, maxLength: 200 })
  @IsString()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @MaxLength(200)
  name!: string;
}
