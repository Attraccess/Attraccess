import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsBoolean } from 'class-validator';

export class DevicePictureSettingsDto {
  @ApiProperty({ description: 'Whether product pictures are downloaded from other sites (zigbee2mqtt.io)' })
  // The value as it was sent: the global implicit conversion would make "false" true.
  @Transform(({ obj }) => obj.downloadProductPictures)
  @IsBoolean()
  downloadProductPictures!: boolean;
}
