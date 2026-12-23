import { ApiProperty, ApiSchema } from '@nestjs/swagger';
import { IsString, MaxLength } from 'class-validator';
import type { MqttServerClientId } from '@attraccess/application-models';
import { MQTT_SERVER_LIMITS, noControlCharacters, notBlank } from './mqtt-server-text-checks';

const MAX_SERVER_NAME_LENGTH = 255;

/** The client ID of one API server, by the server's name. */
@ApiSchema({ name: 'MqttServerClientId' })
export class MqttServerClientIdDto implements MqttServerClientId {
  @IsString()
  @notBlank('serverName')
  @MaxLength(MAX_SERVER_NAME_LENGTH)
  @noControlCharacters('serverName')
  @ApiProperty({
    description: 'Name of the API server: its ATTRACCESS_INSTANCE_NAME, else <hostname>:<port>',
    maxLength: MAX_SERVER_NAME_LENGTH,
    example: 'api-1',
  })
  serverName!: string;

  @IsString()
  @notBlank('clientId')
  @MaxLength(MQTT_SERVER_LIMITS.clientId)
  @noControlCharacters('clientId')
  @ApiProperty({
    description: 'The client ID this server connects with',
    maxLength: MQTT_SERVER_LIMITS.clientId,
    example: 'workshop-1',
  })
  clientId!: string;
}
