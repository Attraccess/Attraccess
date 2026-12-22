import { BadRequestException, type ArgumentMetadata } from '@nestjs/common';
import { MAX_MQTT_SERVER_ID, ParseMqttServerIdPipe } from './mqtt-server-id.pipe';

describe('ParseMqttServerIdPipe', () => {
  const pipe = new ParseMqttServerIdPipe();
  const metadata: ArgumentMetadata = { type: 'param', data: 'mqttServerId' };

  it.each([
    ['1', 1],
    ['42', 42],
    [String(MAX_MQTT_SERVER_ID), MAX_MQTT_SERVER_ID],
  ])('accepts %s', async (value, expected) => {
    await expect(pipe.transform(value, metadata)).resolves.toBe(expected);
  });

  // Outside 1..2147483647 PostgreSQL would refuse the lookup (a 500); not a number at all stays ParseIntPipe's 400.
  it.each(['0', '-1', String(MAX_MQTT_SERVER_ID + 1), '99999999999', 'abc', '1.5'])(
    'answers 400 for %s',
    async (value) => {
      await expect(pipe.transform(value, metadata)).rejects.toBeInstanceOf(BadRequestException);
    },
  );
});
