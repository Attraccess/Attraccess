import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength } from 'class-validator';

export const PICTURE_SOURCES = ['upload', 'product', 'logo'] as const;
export type PictureSource = (typeof PICTURE_SOURCES)[number];

export class DevicePictureImageDto {
  @ApiProperty({ enum: PICTURE_SOURCES, enumName: 'DevicePictureSource' })
  source!: PictureSource;

  @ApiProperty({ description: 'Served by Attraccess', example: '/cdn/device-pictures/shared/1700000000000_ab.webp' })
  url!: string;
}

export class DevicePictureDto {
  @ApiProperty({ description: 'The provider of the device' })
  provider!: string;

  @ApiProperty({ type: String, nullable: true, description: 'The product the provider names; never shown as text' })
  product!: string | null;

  @ApiProperty({ type: String, nullable: true })
  logo!: string | null;

  @ApiProperty({
    type: DevicePictureImageDto,
    isArray: true,
    description: 'The pictures there are, the one to show first: own upload, product picture, logo',
  })
  images!: DevicePictureImageDto[];

  @ApiProperty({ description: 'A picture is being fetched; ask again shortly (`GET /devices/pictures`)' })
  pending!: boolean;
}

export class DevicePictureQueryDto {
  @ApiProperty()
  @IsString()
  @MaxLength(200)
  provider!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  deviceId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  product?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  logo?: string;
}
