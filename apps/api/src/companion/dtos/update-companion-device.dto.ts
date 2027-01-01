import { ApiProperty } from '@nestjs/swagger';
import { COMPANION_AUTO_LOGOFF_SECONDS } from '@attraccess/application-models';
import { Transform } from 'class-transformer';
import { IsBoolean, IsInt, IsNotEmpty, IsString, Max, MaxLength, Min, ValidateIf } from 'class-validator';

/** Needs validators: the global ValidationPipe whitelists, so an undecorated field is stripped and the update is empty. */
export class UpdateCompanionDeviceDto {
  @ApiProperty({ description: 'The new display name of the device', required: false })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  // Not @IsOptional(): it would let null through.
  @ValidateIf((dto: UpdateCompanionDeviceDto) => dto.name !== undefined)
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  name?: string;

  @ApiProperty({
    description: 'Seconds without input after which the lock screen of the PC signs a person out',
    type: 'integer',
    minimum: COMPANION_AUTO_LOGOFF_SECONDS.min,
    maximum: COMPANION_AUTO_LOGOFF_SECONDS.max,
    required: false,
  })
  @ValidateIf((dto: UpdateCompanionDeviceDto) => dto.autoLogoffSeconds !== undefined)
  @IsInt()
  @Min(COMPANION_AUTO_LOGOFF_SECONDS.min)
  @Max(COMPANION_AUTO_LOGOFF_SECONDS.max)
  autoLogoffSeconds?: number;

  @ApiProperty({ description: 'iPads only: whether this iPad takes photos after a wrong PIN', required: false })
  @ValidateIf((dto: UpdateCompanionDeviceDto) => dto.pinPhotos !== undefined)
  @IsBoolean()
  pinPhotos?: boolean;
}
