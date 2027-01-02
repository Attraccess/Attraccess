import { lookup } from 'node:dns/promises';
import { rootCertificates } from 'node:tls';
import type { MqttServerConnectionConfig } from '@attraccess/plugins-backend-sdk';
import { connectionBroker, provisionConnection, sharesLogins } from './connection';

jest.mock('node:dns/promises', () => ({ lookup: jest.fn() }));

const broker = (over: Partial<MqttServerConnectionConfig> = {}): MqttServerConnectionConfig => ({
  id: 2,
  name: 'Workshop broker',
  host: 'broker.fixture.invalid',
  port: 1883,
  useTls: false,
  username: null,
  password: null,
  clientId: null,
  ...over,
});
const controller = { id: 7, hardwareId: 'cc100-door' } as never;
const LOGIN = ['WAGO_MQTT_USERNAME=wago-controller-cc100-door', 'WAGO_MQTT_PASSWORD=new-password'];
const OWN = 'WAGO_MQTT_USE_ENV_CREDENTIALS=true';

function world(servers: MqttServerConnectionConfig[] = [broker()]) {
  const provision = jest.fn(async (_login: unknown): Promise<object> => ({ password: 'new-password' }));
  const context = {
    getMqttServerConfig: jest.fn(async (id: number) => servers.find((server) => server.id === id) ?? null),
    getMqttCredentialProvisioning: () => ({ provision }),
  };
  const wago = {
    getSettings: async () => ({ operationalPrefix: 'makerspace/wago' }),
    retainLatestConfiguration: jest.fn(async () => undefined),
  };
  const settings = (server: MqttServerConnectionConfig, renewed = false) =>
    provisionConnection(context as never, wago as never, controller, { renewed } as never, server);
  return {
    context: context as never,
    wago: wago as never,
    retain: wago.retainLatestConfiguration,
    provision,
    settings,
  };
}

describe('the connection a controller gets', () => {
  it('has a login of its own, limited to its topics', async () => {
    const { settings, provision } = world();
    await expect(settings(broker())).resolves.toEqual({
      environment: ['WAGO_MQTT_URL=mqtt://broker.fixture.invalid:1883', ...LOGIN, OWN],
      caPem: null,
    });
    const own = 'makerspace/wago/v1/controllers/cc100-door';
    expect(provision).toHaveBeenCalledWith({
      mqttServerId: 2,
      identity: 'wago-controller-cc100-door',
      username: 'wago-controller-cc100-door',
      vhost: '/',
      topicPolicy: { publish: [`${own}/#`], subscribe: [`${own}/configuration/desired`, `${own}/commands`] },
    });
  });

  it('carries the new login to go back with only when it replaces the old password', async () => {
    const { settings } = world();
    await expect(settings(broker(), true)).resolves.toMatchObject({ override: [...LOGIN, OWN] });
    await expect(settings(broker(), false)).resolves.not.toHaveProperty('override');
  });

  it('needs a server that creates logins by itself', async () => {
    const { settings, provision } = world();
    provision.mockResolvedValue({ instructions: ['Create the user.'] });
    await expect(settings(broker())).rejects.toThrow('could not create a login');
  });

  it('trusts the private CA of the server, unless the certificate is not checked anyway', async () => {
    const { settings } = world();
    const tls = { useTls: true, port: 8883, caCert: 'PRIVATE CA', tlsServername: 'mqtt.fixture.invalid' };
    const checked = await settings(broker(tls));
    expect(checked.caPem).toBe('PRIVATE CA');
    expect(checked.environment).toEqual([
      'WAGO_MQTT_URL=mqtts://broker.fixture.invalid:8883',
      ...LOGIN,
      'WAGO_MQTT_TLS_SERVERNAME=mqtt.fixture.invalid',
      'NODE_EXTRA_CA_CERTS=/var/lib/attraccess-wago/mqtt-ca.pem',
      OWN,
    ]);
    const unchecked = await settings(broker({ ...tls, tlsInsecure: true }));
    expect(unchecked.caPem).toBeNull();
    expect(unchecked.environment).toContain('WAGO_MQTT_TLS_INSECURE=true');
    expect(unchecked.environment.join('\n')).not.toContain('NODE_EXTRA_CA_CERTS');
  });
});

describe('the server a controller moves to', () => {
  it('is checked before it gets the configuration of the controller', async () => {
    const invalid = broker({ id: 3, useTls: true, caCert: `${rootCertificates[0]}\nnot a certificate` });
    const { context, wago, retain } = world([broker(), invalid]);
    await expect(connectionBroker(context, wago, controller, 9)).rejects.toThrow('MQTT server 9 not found');
    await expect(connectionBroker(context, wago, controller, 3)).rejects.toThrow('PEM certificates only');
    expect(retain).not.toHaveBeenCalled();
    await expect(connectionBroker(context, wago, controller, 2)).resolves.toMatchObject({ id: 2 });
    expect(retain).toHaveBeenCalledWith(controller, 2);
  });

  it('is refused when it is on this server, which the controller cannot reach', async () => {
    const { context, wago, retain } = world([broker({ host: '127.0.0.1' }), broker({ id: 3, host: 'localhost' })]);
    await expect(connectionBroker(context, wago, controller, 2)).rejects.toThrow('the controller can reach');
    await expect(connectionBroker(context, wago, controller, 3)).rejects.toThrow('the controller can reach');
    expect(retain).not.toHaveBeenCalled();
  });
});

describe('a new login on another server entry', () => {
  const addresses: Record<string, string[]> = {
    'broker.fixture.invalid': ['10.0.0.2'],
    'alias.fixture.invalid': ['10.0.0.2'],
    'other.fixture.invalid': ['10.0.0.3'],
  };
  beforeEach(() => {
    jest.mocked(lookup).mockImplementation((async (host: string) => {
      if (!addresses[host]) throw new Error('ENOTFOUND');
      return addresses[host].map((address) => ({ address, family: 4 }));
    }) as never);
  });

  it.each([
    ['replaces', 'the same host', 'BROKER.fixture.invalid', true],
    ['replaces', 'another name of the same host', 'alias.fixture.invalid', true],
    ['leaves', 'another host', 'other.fixture.invalid', false],
    ['leaves', 'a host nobody can look up', 'gone.fixture.invalid', false],
  ])('%s the password of the old one on %s', async (_effect, _place, host, shared) => {
    await expect(sharesLogins(world().context, 2, { host })).resolves.toBe(shared);
  });

  it('leaves the old password of a server entry that is gone', async () => {
    await expect(sharesLogins(world([]).context, 2, { host: 'broker.fixture.invalid' })).resolves.toBe(false);
  });
});
