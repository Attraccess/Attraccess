import { BadRequestException, ValidationPipe, type Type } from '@nestjs/common';
import {
  AddShellyDeviceDto,
  ShellyDiscoveryDto,
  ShellyFirmwareUpdateDto,
  ShellyMqttConfigDto,
  ShellyPasswordDto,
} from './dto';

// Without implicit conversion: the built bundle carries no property types, so the host's pipe converts nothing.
const pipe = new ValidationPipe({ whitelist: true, transform: true });
const check = (metatype: Type<object>, value: unknown) => pipe.transform(value, { type: 'body', metatype });

const mqtt = { enabled: true, host: 'broker.lan', port: 1883, tls: 'off', credentials: { mode: 'manual' } };

describe('Shelly request bodies', () => {
  it.each<[string, Type<object>, unknown]>([
    ['a missing IP address', AddShellyDeviceDto, {}],
    ['a blank IP address', AddShellyDeviceDto, { ipAddress: ' ' }],
    ['a numeric name', AddShellyDeviceDto, { ipAddress: '192.0.2.7', name: 5 }],
    ['a null admin password', AddShellyDeviceDto, { ipAddress: '192.0.2.7', adminPassword: null }],
    ['a numeric admin password', AddShellyDeviceDto, { ipAddress: '192.0.2.7', adminPassword: 42 }],
    ['a blank admin password', AddShellyDeviceDto, { ipAddress: '192.0.2.7', adminPassword: ' ' }],
    ['an overlong admin password', AddShellyDeviceDto, { ipAddress: '192.0.2.7', adminPassword: 'x'.repeat(257) }],
    ['a numeric CIDR', ShellyDiscoveryDto, { cidr: 24 }],
    ['a blank password', ShellyPasswordDto, { password: ' ' }],
    ['an overlong password', ShellyPasswordDto, { password: 'x'.repeat(257) }],
    ['an absent body', ShellyPasswordDto, undefined],
    ['an unknown firmware stage', ShellyFirmwareUpdateDto, { stage: 'nightly' }],
    ['missing enabled', ShellyMqttConfigDto, { ...mqtt, enabled: undefined }],
    ['enabled as a string', ShellyMqttConfigDto, { ...mqtt, enabled: 'false' }],
    ['a port as a string', ShellyMqttConfigDto, { ...mqtt, port: '1883' }],
    ['a numeric host', ShellyMqttConfigDto, { ...mqtt, host: 1 }],
    ['a numeric client id', ShellyMqttConfigDto, { ...mqtt, clientId: 1 }],
    ['a numeric topic prefix', ShellyMqttConfigDto, { ...mqtt, topicPrefix: 1 }],
    ['an unknown TLS mode', ShellyMqttConfigDto, { ...mqtt, tls: 'maybe' }],
    ['missing credentials', ShellyMqttConfigDto, { ...mqtt, credentials: undefined }],
    ['an empty list as credentials', ShellyMqttConfigDto, { ...mqtt, credentials: [] }],
    ['a list of credentials', ShellyMqttConfigDto, { ...mqtt, credentials: [{ mode: 'manual' }] }],
    ['an unknown credentials mode', ShellyMqttConfigDto, { ...mqtt, credentials: { mode: 'other' } }],
    ['server id 0', ShellyMqttConfigDto, { ...mqtt, credentials: { mode: 'provision', mqttServerId: 0 } }],
    ['a numeric MQTT password', ShellyMqttConfigDto, { ...mqtt, credentials: { mode: 'manual', password: 1 } }],
    ['a numeric username', ShellyMqttConfigDto, { ...mqtt, credentials: { mode: 'manual', username: 1 } }],
  ])('refuses %s', async (_name, metatype, value) => {
    await expect(check(metatype, value)).rejects.toThrow(BadRequestException);
  });

  it.each<[string, Type<object>, unknown]>([
    ['a device without name and password', AddShellyDeviceDto, { ipAddress: '192.0.2.7' }],
    ['discovery of the own networks', ShellyDiscoveryDto, {}],
    ['a firmware update without a body', ShellyFirmwareUpdateDto, undefined],
    [
      'disabling MQTT with blank fields',
      ShellyMqttConfigDto,
      { enabled: false, host: '', port: 0, tls: 'off', credentials: { mode: 'manual', username: '' } },
    ],
    ['a port left empty while disabling', ShellyMqttConfigDto, { ...mqtt, enabled: false, port: null }],
    ['provisioned credentials', ShellyMqttConfigDto, { ...mqtt, credentials: { mode: 'provision', mqttServerId: 2 } }],
    ['a null username', ShellyMqttConfigDto, { ...mqtt, credentials: { mode: 'manual', username: null } }],
  ])('accepts %s', async (_name, metatype, value) => {
    await expect(check(metatype, value)).resolves.toBeDefined();
  });

  it('keeps passwords exactly as typed and drops unknown fields', async () => {
    await expect(check(ShellyPasswordDto, { password: ' secret ', extra: 1 })).resolves.toEqual({
      password: ' secret ',
    });
  });
});
