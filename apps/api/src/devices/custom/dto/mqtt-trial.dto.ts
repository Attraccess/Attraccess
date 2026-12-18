// Trying out an MQTT device before it is saved.
import { ApiProperty } from '@nestjs/swagger';
import { IsString, MaxLength } from 'class-validator';
import { ListeningTrialDto, TrialDto } from './trial.dto';

/** The server is the one of the definition. */
export class TestMqttDeviceConnectionDto extends TrialDto {}

export class TestMqttDeviceStateDto extends ListeningTrialDto {
  @ApiProperty({ description: 'The `key` of the state' })
  @IsString()
  @MaxLength(80)
  stateKey!: string;
}

export class TestMqttDeviceEventDto extends ListeningTrialDto {
  @ApiProperty({ description: 'The `key` of the event' })
  @IsString()
  @MaxLength(80)
  eventKey!: string;
}
