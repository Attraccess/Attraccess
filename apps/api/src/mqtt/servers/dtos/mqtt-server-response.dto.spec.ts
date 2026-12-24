import type { MqttServerRecord } from '@attraccess/application-models';
import { toMqttServerDto } from './mqtt-server-response.dto';

const server = (password: string | null): MqttServerRecord => ({
  id: 1,
  name: 'Broker',
  host: 'b.example',
  port: 1883,
  username: 'u',
  password,
  clientIdMode: 'automatic',
  clientId: null,
  clientIdNamePosition: 'after',
  clientIdsByServer: [],
  useTls: false,
  caCert: null,
  tlsInsecure: false,
  tlsServername: null,
  defaultPublishQos: 0,
  defaultPublishRetain: false,
  defaultSubscribeQos: 0,
  createdAt: new Date(0),
  updatedAt: new Date(0),
});

describe('toMqttServerDto', () => {
  it('says whether a password is saved, never what it is', () => {
    const withPassword = toMqttServerDto(server('enc:s3cr3t'));
    expect(withPassword.hasPassword).toBe(true);
    expect(withPassword).not.toHaveProperty('password');
    expect(JSON.stringify(withPassword)).not.toContain('s3cr3t');
  });

  it.each([null, ''])('has no password for %p', (password) => {
    expect(toMqttServerDto(server(password)).hasPassword).toBe(false);
  });
});
