import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsBoolean } from 'class-validator';

export class SetUserDisabledDto {
  @ApiProperty({ description: 'true disables the user, false enables them again', example: true })
  // The raw value: the global implicit conversion would turn the string "false" into true.
  @Transform(({ obj, key }) => obj[key])
  @IsBoolean()
  isDisabled!: boolean;
}
