// Trying out an HTTP device before it is saved.
import { ApiProperty } from '@nestjs/swagger';
import { IsString, MaxLength } from 'class-validator';
import { TrialDto } from './trial.dto';

export class TestHttpDeviceConnectionDto extends TrialDto {
  @ApiProperty({ description: 'The `id` of the connection' })
  @IsString()
  @MaxLength(80)
  connectionId!: string;
}

export class TestHttpDeviceStateDto extends TrialDto {
  @ApiProperty({ description: 'The `key` of the state' })
  @IsString()
  @MaxLength(80)
  stateKey!: string;
}
