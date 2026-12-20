import { ApiProperty, ApiSchema } from '@nestjs/swagger';
import type { MqttConnectionStateName } from '../../mqtt-connection-state';

export const MQTT_CONNECTION_STATES: readonly MqttConnectionStateName[] = [
  'connected',
  'connecting',
  'error',
  'not_in_use',
];

/** The live connection state of one MQTT server, over all API instances. */
@ApiSchema({ name: 'MqttServerConnectionStatus' })
export class MqttServerConnectionStatusDto {
  @ApiProperty({
    description:
      'connected; connecting (an attempt or reconnect runs, no error known); error (the last attempt failed); ' +
      'not_in_use (no instance holds a connection because nothing subscribes to the server)',
    enum: MQTT_CONNECTION_STATES,
    example: 'connected',
  })
  state!: MqttConnectionStateName;

  @ApiProperty({
    description: 'When the state began to hold; null when the server is not in use',
    type: 'string',
    format: 'date-time',
    nullable: true,
  })
  since!: string | null;

  @ApiProperty({
    description: 'The error of the last failed attempt; null when there is none',
    type: 'string',
    nullable: true,
    example: 'Connection refused: Not authorized',
  })
  lastError!: string | null;
}
