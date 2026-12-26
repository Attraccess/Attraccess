import { mayHaveBeenSent } from './plugin-mqtt-publish';

const named = (name: string) => Object.assign(new Error('no answer'), { name });

it.each([
  ['the broker did not answer in time', named('MqttAcknowledgementTimeoutError'), true],
  ['the connection ended before the answer', new Error('Connection closed'), true],
  ['there was no connection', named('MqttConnectionTimeoutError'), false],
  ['of anything else', new Error('MQTT server with ID 3 not found'), false],
  ['of something that is no error', 'MqttAcknowledgementTimeoutError', false],
])('a publish that failed because %s', (_why, error, expected) => {
  expect(mayHaveBeenSent(error)).toBe(expected);
});
