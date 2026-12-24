import { ApiProperty, ApiSchema, PickType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsBoolean, IsInt, IsOptional, Max, Min } from 'class-validator';
import { ToBoolean } from '../../../common/request-transformers';
import { CreateMqttServerDto } from './update-mqtt-server.dto';

/** The steps of a connection test, in the order they run. */
export const MQTT_CONNECTION_TEST_STEPS = ['dns', 'tcp', 'tls', 'login'] as const;
export type MqttConnectionTestStep = (typeof MQTT_CONNECTION_TEST_STEPS)[number];
export type MqttConnectionTestStepStatus = 'ok' | 'failed' | 'skipped' | 'not_run';

/** The connection settings to test (saved or not), with the saved server whose password may stand in. */
export class TestMqttConnectionDto extends PickType(CreateMqttServerDto, [
  'host',
  'port',
  'useTls',
  'caCert',
  'tlsServername',
  'tlsInsecure',
  'username',
  'password',
  'clientId',
  'clientIdMode',
  'clientIdNamePosition',
  'clientIdsByServer',
] as const) {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  // The largest id PostgreSQL's integer column holds: a larger one is a 400, not a failed query.
  @Max(2_147_483_647)
  @ApiProperty({
    description:
      'A saved server: when no password is given, its saved password is used, but only for the saved host, port ' +
      'and TLS settings',
    required: false,
    type: 'integer',
    minimum: 1,
    maximum: 2_147_483_647,
  })
  serverId?: number;

  @IsOptional()
  @ToBoolean()
  @IsBoolean()
  @ApiProperty({
    description: 'Test without a password, also when the saved server has one',
    required: false,
    default: false,
  })
  clearPassword?: boolean;
}

@ApiSchema({ name: 'MqttConnectionTestStepResult' })
export class MqttConnectionTestStepDto {
  @ApiProperty({ enum: MQTT_CONNECTION_TEST_STEPS, example: 'dns' })
  step!: MqttConnectionTestStep;

  @ApiProperty({ enum: ['ok', 'failed', 'skipped', 'not_run'], example: 'ok' })
  status!: MqttConnectionTestStepStatus;

  @ApiProperty({ type: 'integer', nullable: true, description: 'How long the step took; null when it did not run' })
  durationMs!: number | null;

  @ApiProperty({
    type: 'string',
    nullable: true,
    description: 'What the step found, or the underlying error',
    example: 'getaddrinfo ENOTFOUND broker.invalid',
  })
  message!: string | null;
}

@ApiSchema({ name: 'MqttConnectionTestResult' })
export class MqttConnectionTestResultDto {
  @ApiProperty({ description: 'Whether every step that ran passed' })
  ok!: boolean;

  @ApiProperty({
    type: 'string',
    enum: MQTT_CONNECTION_TEST_STEPS,
    nullable: true,
    description: 'The step that failed, if any; null when the test passed',
  })
  failedStep!: MqttConnectionTestStep | null;

  @ApiProperty({ type: () => [MqttConnectionTestStepDto] })
  steps!: MqttConnectionTestStepDto[];
}
