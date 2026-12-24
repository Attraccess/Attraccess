import { ApiProperty, ApiSchema } from '@nestjs/swagger';

/** The API servers running now, by the names the client ID modes use. */
@ApiSchema({ name: 'MqttRunningServers' })
export class MqttRunningServersDto {
  @ApiProperty({
    description: 'The names of the running API servers, each once; the one that answers comes first',
    type: [String],
    example: ['api-1', 'api-2'],
  })
  names!: string[];
}
