import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  HttpException,
  NotFoundException,
} from '@nestjs/common';
import { ShellyController } from './controller';
import { ShellyMqttService, ZIGBEE_MODE_MESSAGE } from './mqtt/service';
import type { DeviceMqttState } from '../communication/mqtt-api.service';
import type { MqttConfigBody } from './mqtt/validation';

const GEN2_STATE: DeviceMqttState = {
  enabled: true,
  host: 'broker.lan',
  port: 1883,
  tls: 'off',
  username: 'pro1',
  clientId: 'shellypro1-AABBCC',
  topicPrefix: 'shellypro1-AABBCC',
  connected: true,
  deviceId: 'shellypro1-AABBCC',
};

const GEN1_STATE: DeviceMqttState = {
  enabled: false,
  host: '',
  port: 1883,
  tls: 'off',
  username: null,
  clientId: 'shelly1-B929CC',
  topicPrefix: null,
  connected: false,
  deviceId: 'shelly1-B929CC',
};

const PROVISIONED_PASSWORD = 'generated-broker-password';

function setup({ generation = 2, state = GEN2_STATE }: { generation?: number; state?: DeviceMqttState } = {}) {
  const device = { id: 4, name: 'Pro 1', ipAddress: '192.168.1.40', generation, authState: 'none' };
  const registry = {
    findById: jest.fn().mockResolvedValue(device),
    findMqttProvisioning: jest.fn().mockResolvedValue(null),
    saveMqttProvisioning: jest.fn(),
    isMqttProvisioningHeldElsewhere: jest.fn().mockResolvedValue(false),
    delete: jest.fn(),
  };
  const credentials = {
    callDevice: jest.fn((target, call) => call({ ipAddress: target.ipAddress, generation: target.generation })),
  };
  const mqttApi = {
    getMqttState: jest.fn().mockResolvedValue(state),
    setMqttConfig: jest.fn().mockResolvedValue({ rebooted: true, restartUnconfirmed: false }),
    getZigbeeMode: jest.fn().mockResolvedValue(false),
  };
  const provisioning = {
    availableProviders: jest.fn().mockResolvedValue([{ providerId: 'rabbitmq', displayName: 'RabbitMQ' }]),
    provision: jest.fn(async (request) => ({
      providerId: 'rabbitmq',
      identity: request.identity,
      username: request.username,
      vhost: request.vhost,
      password: PROVISIONED_PASSWORD,
    })),
    rotate: jest.fn(async (request) => ({
      providerId: 'rabbitmq',
      identity: request.identity,
      username: request.username,
      vhost: request.vhost,
      password: PROVISIONED_PASSWORD,
    })),
    revoke: jest.fn().mockResolvedValue(undefined),
  };
  const logger = { warn: jest.fn() };
  const context = { getMqttCredentialProvisioning: () => provisioning, logger };
  const mqtt = new ShellyMqttService(context as never, registry as never, credentials as never, mqttApi as never);
  const controller = new ShellyController(
    registry as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    credentials as never,
    mqtt,
    {} as never,
  );
  return { controller, registry, mqttApi, provisioning, logger, device };
}

const manual = (overrides: Partial<MqttConfigBody> = {}, credentials = {}): MqttConfigBody => ({
  enabled: true,
  host: 'broker.lan',
  port: 1883,
  tls: 'off',
  credentials: { mode: 'manual', username: 'pro1', ...credentials },
  ...overrides,
});

const provision = (overrides: Partial<MqttConfigBody> = {}): MqttConfigBody => ({
  enabled: true,
  host: '192.168.1.5',
  port: 1883,
  tls: 'off',
  credentials: { mode: 'provision', mqttServerId: 2 },
  ...overrides,
});

describe('ShellyController MQTT configuration (ATT-499)', () => {
  describe('GET devices/:id/mqtt', () => {
    it('returns the device settings, connection and provisioning without any password or device id', async () => {
      const { controller, registry } = setup();
      registry.findMqttProvisioning.mockResolvedValue({ mqttServerId: 2, username: 'shelly-shellypro1-aabbcc' });

      const state = await controller.mqttState(4);

      expect(state).toEqual({
        generation: 2,
        zigbeeMode: false,
        enabled: true,
        host: 'broker.lan',
        port: 1883,
        tls: 'off',
        username: 'pro1',
        clientId: 'shellypro1-AABBCC',
        topicPrefix: 'shellypro1-AABBCC',
        connected: true,
        provisioned: { mqttServerId: 2, username: 'shelly-shellypro1-aabbcc' },
        provisioningUsername: 'shelly-shellypro1-aabbcc',
      });
    });

    it('reports Zigbee mode without reading the MQTT settings', async () => {
      const { controller, mqttApi } = setup();
      mqttApi.getZigbeeMode.mockResolvedValue(true);

      await expect(controller.mqttState(4)).resolves.toMatchObject({ zigbeeMode: true, enabled: false });
      expect(mqttApi.getMqttState).not.toHaveBeenCalled();
    });

    it('maps an unreachable device to 502', async () => {
      const { controller, mqttApi } = setup();
      mqttApi.getZigbeeMode.mockRejectedValue(new Error('connect ETIMEDOUT'));
      await expect(controller.mqttState(4)).rejects.toBeInstanceOf(BadGatewayException);
    });
  });

  describe('GET mqtt/servers/:serverId/provisioning', () => {
    it('is available with exactly one provider', async () => {
      const { controller, provisioning } = setup();
      await expect(controller.mqttProvisioning(2)).resolves.toEqual({ available: true, providerName: 'RabbitMQ' });
      expect(provisioning.availableProviders).toHaveBeenCalledWith(2);
    });

    it.each([[[]], [[{ displayName: 'A' }, { displayName: 'B' }]]])(
      'is unavailable with no or several providers',
      async (providers) => {
        const { controller, provisioning } = setup();
        provisioning.availableProviders.mockResolvedValue(providers);
        await expect(controller.mqttProvisioning(2)).resolves.toEqual({ available: false, providerName: null });
      },
    );
  });

  describe('PUT validation', () => {
    it.each<[string, MqttConfigBody, RegExp]>([
      ['missing enabled', { ...manual(), enabled: undefined }, /enabled/],
      ['empty host', manual({ host: ' ' }), /host is required/],
      ['scheme in host', manual({ host: 'mqtt://broker' }), /scheme/],
      ['spaces in host', manual({ host: 'my broker' }), /spaces/],
      ['port in host', manual({ host: 'broker:1883' }), /port field/],
      ['port 0', manual({ port: 0 }), /port/],
      ['port 65536', manual({ port: 65536 }), /port/],
      ['unknown tls', manual({ tls: 'maybe' as never }), /tls/],
      ['no credentials mode', { ...manual(), credentials: undefined }, /credentials.mode/],
      ['no username', manual({}, { username: ' ' }), /username is required/],
      ['changed username without password', manual({}, { username: 'other' }), /password is required when/],
      ['too long password', manual({}, { password: 'x'.repeat(257) }), /at most 256/],
      ['wildcard client id', manual({ clientId: 'a/#' }), /clientId/],
      ['bad server id', provision({ credentials: { mode: 'provision', mqttServerId: 0 } }), /mqttServerId/],
    ])('rejects %s with 400', async (_name, body, message) => {
      const { controller, mqttApi } = setup();
      await expect(controller.configureMqtt(4, body)).rejects.toThrow(BadRequestException);
      await expect(controller.configureMqtt(4, body)).rejects.toThrow(message);
      expect(mqttApi.setMqttConfig).not.toHaveBeenCalled();
    });

    it('needs a password when MQTT is off on the device', async () => {
      const { controller } = setup({ state: { ...GEN2_STATE, enabled: false } });
      await expect(controller.configureMqtt(4, manual())).rejects.toThrow(/while MQTT is off/);
    });

    it('rejects TLS on Gen1', async () => {
      const { controller } = setup({ generation: 1, state: GEN1_STATE });
      await expect(controller.configureMqtt(4, manual({ tls: 'verify' }, { password: 'pw' }))).rejects.toThrow(
        /Gen1 devices do not support MQTT over TLS/,
      );
    });
  });

  describe('PUT manual credentials', () => {
    it('keeps the device password when the password is blank and the user is unchanged', async () => {
      const { controller, mqttApi } = setup();
      const result = await controller.configureMqtt(4, manual({ clientId: 'pro1' }, { password: '  ' }));

      expect(mqttApi.setMqttConfig).toHaveBeenCalledWith(
        { ipAddress: '192.168.1.40', generation: 2 },
        {
          enabled: true,
          host: 'broker.lan',
          port: 1883,
          tls: 'off',
          username: 'pro1',
          password: undefined,
          clientId: 'pro1',
          topicPrefix: undefined,
        },
      );
      expect(result).toMatchObject({ enabled: true, clientId: 'pro1', connected: false, revokeFailed: null });
    });

    it('re-reads the device when it applied the settings without a restart', async () => {
      const { controller, mqttApi } = setup();
      mqttApi.setMqttConfig.mockResolvedValue({ rebooted: false, restartUnconfirmed: false });
      await expect(controller.configureMqtt(4, manual({}, { password: 'pw' }))).resolves.toMatchObject({
        connected: true,
      });
      expect(mqttApi.getMqttState).toHaveBeenCalledTimes(2);
    });

    it('never returns the password it sent', async () => {
      const { controller } = setup();
      const result = await controller.configureMqtt(4, manual({}, { password: 'typed-secret' }));
      expect(JSON.stringify(result)).not.toContain('typed-secret');
    });

    it('sends Gen1 settings without a topic prefix', async () => {
      const { controller, mqttApi } = setup({ generation: 1, state: GEN1_STATE });
      await controller.configureMqtt(4, manual({ topicPrefix: 'ignored' }, { password: 'pw' }));
      expect(mqttApi.setMqttConfig.mock.calls[0][1]).toMatchObject({ topicPrefix: undefined, password: 'pw' });
    });
  });

  it('refuses a device in Zigbee mode with 409 and pushes nothing', async () => {
    const { controller, mqttApi, provisioning } = setup();
    mqttApi.getZigbeeMode.mockResolvedValue(true);

    await expect(controller.configureMqtt(4, provision())).rejects.toThrow(new ConflictException(ZIGBEE_MODE_MESSAGE));
    expect(provisioning.provision).not.toHaveBeenCalled();
    expect(mqttApi.setMqttConfig).not.toHaveBeenCalled();
  });

  describe('PUT automatic credentials', () => {
    it('provisions shelly-<device id> with the Gen2+ topic policy, pushes it, and stores only the identity', async () => {
      const { controller, mqttApi, provisioning, registry } = setup();

      const result = await controller.configureMqtt(4, provision({ clientId: 'pro1', topicPrefix: 'workshop/pro1' }));

      expect(provisioning.provision).toHaveBeenCalledWith({
        mqttServerId: 2,
        // The MQTT client id the device connects with, which brokers scope its session by.
        identity: 'pro1',
        username: 'shelly-shellypro1-aabbcc',
        vhost: '/',
        topicPolicy: { publish: ['workshop/pro1/#'], subscribe: ['workshop/pro1/#', 'pro1/rpc'] },
      });
      expect(mqttApi.setMqttConfig.mock.calls[0][1]).toMatchObject({
        username: 'shelly-shellypro1-aabbcc',
        password: PROVISIONED_PASSWORD,
      });
      expect(registry.saveMqttProvisioning).toHaveBeenCalledWith(4, {
        mqttServerId: 2,
        username: 'shelly-shellypro1-aabbcc',
      });
      expect(JSON.stringify(registry.saveMqttProvisioning.mock.calls)).not.toContain(PROVISIONED_PASSWORD);
      expect(JSON.stringify(result)).not.toContain(PROVISIONED_PASSWORD);
      expect(result).toMatchObject({
        provisioned: { mqttServerId: 2, username: 'shelly-shellypro1-aabbcc' },
        username: 'shelly-shellypro1-aabbcc',
        revokeFailed: null,
      });
    });

    it('uses the fixed Gen1 topics', async () => {
      const { controller, provisioning } = setup({ generation: 1, state: GEN1_STATE });
      await controller.configureMqtt(4, provision());
      expect(provisioning.provision.mock.calls[0][0]).toMatchObject({
        username: 'shelly-shelly1-b929cc',
        topicPolicy: {
          publish: ['shellies/shelly1-B929CC/#', 'shellies/announce'],
          subscribe: ['shellies/shelly1-B929CC/#', 'shellies/command'],
        },
      });
    });

    it('rotates the identity it already created on the same server', async () => {
      const { controller, provisioning, registry } = setup();
      registry.findMqttProvisioning.mockResolvedValue({ mqttServerId: 2, username: 'shelly-shellypro1-aabbcc' });

      await controller.configureMqtt(4, provision());

      expect(provisioning.rotate).toHaveBeenCalledTimes(1);
      expect(provisioning.provision).not.toHaveBeenCalled();
      expect(provisioning.revoke).not.toHaveBeenCalled();
    });

    it('provisions on the new server and revokes the old identity when the server changes', async () => {
      const { controller, provisioning, registry } = setup();
      registry.findMqttProvisioning.mockResolvedValue({ mqttServerId: 1, username: 'shelly-shellypro1-aabbcc' });

      await controller.configureMqtt(4, provision());

      expect(provisioning.provision).toHaveBeenCalledWith(expect.objectContaining({ mqttServerId: 2 }));
      expect(provisioning.revoke).toHaveBeenCalledWith({
        mqttServerId: 1,
        identity: 'shelly-shellypro1-aabbcc',
        username: 'shelly-shellypro1-aabbcc',
        vhost: '/',
      });
    });

    it('removes the old identity before creating the new one, since both servers may be the same broker', async () => {
      const { controller, provisioning, registry, mqttApi } = setup();
      registry.findMqttProvisioning.mockResolvedValue({ mqttServerId: 1, username: 'shelly-shellypro1-aabbcc' });

      await expect(controller.configureMqtt(4, provision())).resolves.toMatchObject({
        provisioned: { mqttServerId: 2, username: 'shelly-shellypro1-aabbcc' },
        revokeFailed: null,
      });

      // One broker reached as server 1 and 2: a revoke after the push would delete the user the device now uses.
      expect(provisioning.revoke).toHaveBeenCalledTimes(1);
      expect(provisioning.revoke.mock.invocationCallOrder[0]).toBeLessThan(
        provisioning.provision.mock.invocationCallOrder[0],
      );
      expect(provisioning.provision.mock.invocationCallOrder[0]).toBeLessThan(
        mqttApi.setMqttConfig.mock.invocationCallOrder[0],
      );
      expect(registry.saveMqttProvisioning).toHaveBeenLastCalledWith(4, {
        mqttServerId: 2,
        username: 'shelly-shellypro1-aabbcc',
      });
    });

    it('reports a failed removal of the old identity on a server switch as a warning', async () => {
      const { controller, provisioning, registry } = setup();
      const previous = { mqttServerId: 1, username: 'shelly-shellypro1-aabbcc' };
      registry.findMqttProvisioning.mockResolvedValue(previous);
      provisioning.revoke.mockRejectedValue(new Error('management API down'));

      await expect(controller.configureMqtt(4, provision())).resolves.toMatchObject({ revokeFailed: previous });
      expect(provisioning.revoke).toHaveBeenCalledTimes(1);
    });

    it('tells the admin to save again when the push after a server switch fails', async () => {
      const { controller, provisioning, registry, mqttApi } = setup();
      registry.findMqttProvisioning.mockResolvedValue({ mqttServerId: 1, username: 'shelly-shellypro1-aabbcc' });
      mqttApi.setMqttConfig.mockRejectedValue(new Error('timeout'));

      await expect(controller.configureMqtt(4, provision())).rejects.toThrow(/previous broker user.*Save again/);
      // The old user, then the one created for the failed push.
      expect(provisioning.revoke).toHaveBeenCalledTimes(2);
      expect(registry.saveMqttProvisioning).toHaveBeenCalledWith(4, null);
      expect(registry.saveMqttProvisioning).toHaveBeenCalledTimes(1);
    });

    it('answers 409 and pushes nothing when the server has no provider', async () => {
      const { controller, provisioning, mqttApi } = setup();
      provisioning.availableProviders.mockResolvedValue([]);
      await expect(controller.configureMqtt(4, provision())).rejects.toBeInstanceOf(ConflictException);
      expect(provisioning.provision).not.toHaveBeenCalled();
      expect(mqttApi.setMqttConfig).not.toHaveBeenCalled();
    });

    it('answers 409 and pushes nothing when provisioning returns manual instructions', async () => {
      const { controller, provisioning, mqttApi, registry } = setup();
      provisioning.provision.mockResolvedValue({
        mqttServerId: 2,
        username: 'shelly-shellypro1-aabbcc',
        vhost: '/',
        publishTopics: [],
        subscribeTopics: [],
        instructions: ['Create MQTT user'],
      } as never);

      await expect(controller.configureMqtt(4, provision())).rejects.toBeInstanceOf(ConflictException);
      expect(mqttApi.setMqttConfig).not.toHaveBeenCalled();
      expect(registry.saveMqttProvisioning).not.toHaveBeenCalled();
    });

    it('revokes the user it just created when the push fails', async () => {
      const { controller, provisioning, mqttApi, registry } = setup();
      mqttApi.setMqttConfig.mockRejectedValue(new Error('connect EHOSTUNREACH'));

      await expect(controller.configureMqtt(4, provision())).rejects.toBeInstanceOf(BadGatewayException);
      expect(provisioning.revoke).toHaveBeenCalledWith(
        expect.objectContaining({ mqttServerId: 2, username: 'shelly-shellypro1-aabbcc' }),
      );
      expect(registry.saveMqttProvisioning).not.toHaveBeenCalled();
    });

    it('names the created user when removing it after a failed push fails too', async () => {
      const { controller, provisioning, mqttApi } = setup();
      mqttApi.setMqttConfig.mockRejectedValue(new Error('connect EHOSTUNREACH'));
      provisioning.revoke.mockRejectedValue(new Error('management API down'));

      await expect(controller.configureMqtt(4, provision())).rejects.toThrow(
        /shelly-shellypro1-aabbcc.*could not be removed/,
      );
    });

    it('tells the admin to save again when the push after a rotation fails, and keeps the identity', async () => {
      const { controller, provisioning, mqttApi, registry } = setup();
      registry.findMqttProvisioning.mockResolvedValue({ mqttServerId: 2, username: 'shelly-shellypro1-aabbcc' });
      mqttApi.setMqttConfig.mockRejectedValue(new Error('timeout'));

      await expect(controller.configureMqtt(4, provision())).rejects.toThrow(/Save again to retry/);
      expect(provisioning.revoke).not.toHaveBeenCalled();
    });
  });

  describe('review fixes (ATT-499)', () => {
    const previous = { mqttServerId: 1, username: 'shelly-shellypro1-aabbcc' };

    it('tells the admin when creating the user fails after the old one was removed on a server switch', async () => {
      const { controller, provisioning, registry, mqttApi } = setup();
      registry.findMqttProvisioning.mockResolvedValue(previous);
      provisioning.provision.mockRejectedValue(
        new BadRequestException('RabbitMQ MQTT topic policies cannot contain dots.'),
      );

      const error = await controller.configureMqtt(4, provision()).catch((err: unknown) => err);

      expect((error as HttpException).getStatus()).toBe(400);
      expect((error as Error).message).toMatch(/cannot contain dots.*previous broker user was already removed/);
      expect(mqttApi.setMqttConfig).not.toHaveBeenCalled();
    });

    it('tells the admin when the provider answers with instructions after the old user was removed', async () => {
      const { controller, provisioning, registry } = setup();
      registry.findMqttProvisioning.mockResolvedValue(previous);
      provisioning.provision.mockResolvedValue({ instructions: ['Create MQTT user'] } as never);

      await expect(controller.configureMqtt(4, provision())).rejects.toThrow(
        /previous broker user was already removed/,
      );
    });

    it('maps a plain provider failure to 502', async () => {
      const { controller, provisioning } = setup();
      provisioning.provision.mockRejectedValue(new Error('ECONNREFUSED'));

      await expect(controller.configureMqtt(4, provision())).rejects.toBeInstanceOf(BadGatewayException);
    });

    it('does not claim the old user is gone, nor forget it, when its removal and the push both fail', async () => {
      const { controller, provisioning, registry, mqttApi } = setup();
      registry.findMqttProvisioning.mockResolvedValue(previous);
      mqttApi.setMqttConfig.mockRejectedValue(new Error('timeout'));
      provisioning.revoke.mockRejectedValue(new Error('management API down'));

      const error = await controller.configureMqtt(4, provision()).catch((err: unknown) => err);

      expect((error as Error).message).not.toMatch(/previous broker user was already removed/);
      // The server-1 user still exists, so its record stays.
      expect(registry.saveMqttProvisioning).not.toHaveBeenCalled();
    });

    it('records a created user it could not remove after a failed push, so a later save or delete removes it', async () => {
      const { controller, provisioning, registry, mqttApi } = setup();
      mqttApi.setMqttConfig.mockRejectedValue(new Error('timeout'));
      provisioning.revoke.mockRejectedValue(new Error('management API down'));

      await expect(controller.configureMqtt(4, provision())).rejects.toThrow(/saving again reuses it/);
      expect(registry.saveMqttProvisioning).toHaveBeenCalledWith(4, {
        mqttServerId: 2,
        username: 'shelly-shellypro1-aabbcc',
      });
    });

    it('refuses manual credentials with the username of the broker user Attraccess created', async () => {
      const { controller, provisioning, registry, mqttApi } = setup();
      registry.findMqttProvisioning.mockResolvedValue(previous);

      await expect(
        controller.configureMqtt(4, manual({}, { username: 'shelly-shellypro1-aabbcc' })),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(mqttApi.setMqttConfig).not.toHaveBeenCalled();
      expect(provisioning.revoke).not.toHaveBeenCalled();
    });

    it.each([
      ['topic prefix', { ...GEN2_STATE, topicPrefix: '+' }],
      ['client id', { ...GEN2_STATE, clientId: 'shellies/#' }],
      ['device id', { ...GEN2_STATE, deviceId: 'a/+' }],
    ])('refuses a %s reported by the device that would widen the broker permissions', async (_label, state) => {
      const { controller, provisioning } = setup({ state });

      await expect(controller.configureMqtt(4, provision())).rejects.toBeInstanceOf(BadRequestException);
      expect(provisioning.provision).not.toHaveBeenCalled();
    });

    it('uses the device client id as the broker identity when none is typed', async () => {
      const { controller, provisioning } = setup();

      await controller.configureMqtt(4, provision());

      expect(provisioning.provision).toHaveBeenCalledWith(
        expect.objectContaining({ identity: 'shellypro1-AABBCC', username: 'shelly-shellypro1-aabbcc' }),
      );
    });

    it('leaves a broker user alone that another record of the same device still holds', async () => {
      const { controller, provisioning, registry } = setup();
      registry.findMqttProvisioning.mockResolvedValue(previous);
      registry.isMqttProvisioningHeldElsewhere.mockResolvedValue(true);

      await expect(controller.remove(4)).resolves.toEqual({ deleted: true, revokeFailed: null });
      expect(provisioning.revoke).not.toHaveBeenCalled();
    });

    it('never removes a broker user this plugin did not name', async () => {
      const { controller, provisioning, registry } = setup();
      registry.findMqttProvisioning.mockResolvedValue({ mqttServerId: 1, username: 'wago-controller-1' });

      await expect(controller.remove(4)).resolves.toEqual({ deleted: true, revokeFailed: null });
      expect(provisioning.revoke).not.toHaveBeenCalled();
    });

    it('keeps the previous user and its record when a manual push fails', async () => {
      const { controller, provisioning, registry, mqttApi } = setup();
      registry.findMqttProvisioning.mockResolvedValue(previous);
      mqttApi.setMqttConfig.mockRejectedValue(new Error('timeout'));

      await expect(
        controller.configureMqtt(4, manual({}, { username: 'manual-user', password: 'pw' })),
      ).rejects.toBeInstanceOf(BadGatewayException);
      expect(provisioning.revoke).not.toHaveBeenCalled();
      expect(registry.saveMqttProvisioning).not.toHaveBeenCalled();
    });

    it('reports a save without restart as applied when the device cannot be read right after', async () => {
      const { controller, mqttApi } = setup();
      mqttApi.setMqttConfig.mockResolvedValue({ rebooted: false, restartUnconfirmed: false });
      mqttApi.getZigbeeMode.mockResolvedValueOnce(false).mockRejectedValueOnce(new Error('timeout'));

      await expect(controller.configureMqtt(4, manual({ host: 'new.lan' }, { password: 'pw' }))).resolves.toMatchObject(
        { host: 'new.lan', connected: false, revokeFailed: null },
      );
    });

    it('passes on a restart the device did not confirm', async () => {
      const { controller, mqttApi } = setup();
      mqttApi.setMqttConfig.mockResolvedValue({ rebooted: true, restartUnconfirmed: true });

      await expect(controller.configureMqtt(4, manual({}, { password: 'pw' }))).resolves.toMatchObject({
        restartUnconfirmed: true,
      });
    });

    it('does not call an old user removed when another record still holds it', async () => {
      const { controller, registry, mqttApi } = setup();
      registry.findMqttProvisioning.mockResolvedValue(previous);
      registry.isMqttProvisioningHeldElsewhere.mockImplementation(
        async (_id: number, user: { mqttServerId: number }) => user.mqttServerId === 1,
      );
      mqttApi.setMqttConfig.mockRejectedValue(new Error('timeout'));

      const error = await controller.configureMqtt(4, provision()).catch((err: unknown) => err);

      expect((error as Error).message).not.toMatch(/previous broker user was already removed/);
      expect(registry.saveMqttProvisioning).not.toHaveBeenCalledWith(4, null);
    });

    it('maps a provider 404 to 502, since the broker failed, not the route', async () => {
      const { controller, provisioning } = setup();
      provisioning.provision.mockRejectedValue(new NotFoundException('Not found on the RabbitMQ side.'));

      await expect(controller.configureMqtt(4, provision())).rejects.toBeInstanceOf(BadGatewayException);
    });

    it('accepts a bracketed IPv6 host and stores it without brackets', async () => {
      const { controller, mqttApi } = setup();

      await controller.configureMqtt(4, manual({ host: '[fd00::1]' }, { password: 'pw' }));

      expect(mqttApi.setMqttConfig.mock.calls[0][1]).toMatchObject({ host: 'fd00::1' });
    });
  });

  describe('revoking a provisioned identity the device stops using', () => {
    const previous = { mqttServerId: 2, username: 'shelly-shellypro1-aabbcc' };

    it('revokes it when switching to manual credentials', async () => {
      const { controller, provisioning, registry } = setup();
      registry.findMqttProvisioning.mockResolvedValue(previous);

      await expect(
        controller.configureMqtt(4, manual({}, { username: 'manual-user', password: 'pw' })),
      ).resolves.toMatchObject({ provisioned: null, revokeFailed: null });
      expect(provisioning.revoke).toHaveBeenCalledWith(expect.objectContaining(previous));
      expect(registry.saveMqttProvisioning).toHaveBeenCalledWith(4, null);
    });

    it('revokes it when MQTT is switched off, and sends only the switch', async () => {
      const { controller, provisioning, registry, mqttApi } = setup();
      registry.findMqttProvisioning.mockResolvedValue(previous);

      await controller.configureMqtt(4, { enabled: false, credentials: { mode: 'provision', mqttServerId: 2 } });

      expect(provisioning.provision).not.toHaveBeenCalled();
      expect(mqttApi.setMqttConfig.mock.calls[0][1]).toMatchObject({ enabled: false, host: 'broker.lan' });
      expect(provisioning.revoke).toHaveBeenCalledWith(expect.objectContaining(previous));
    });

    it('reports a failed revoke as a warning without blocking the change', async () => {
      const { controller, provisioning, registry, logger } = setup();
      registry.findMqttProvisioning.mockResolvedValue(previous);
      provisioning.revoke.mockRejectedValue(new Error('management API down'));

      await expect(
        controller.configureMqtt(4, manual({}, { username: 'manual-user', password: 'pw' })),
      ).resolves.toMatchObject({ revokeFailed: previous });
      expect(registry.saveMqttProvisioning).toHaveBeenCalledWith(4, null);
      expect(logger.warn).toHaveBeenCalled();
    });

    it('treats manual revoke instructions (no provider any more) as a failed revoke', async () => {
      const { controller, provisioning, registry } = setup();
      registry.findMqttProvisioning.mockResolvedValue(previous);
      provisioning.revoke.mockResolvedValue({ instructions: ['Remove it'] } as never);

      await expect(
        controller.configureMqtt(4, manual({}, { username: 'manual-user', password: 'pw' })),
      ).resolves.toMatchObject({ revokeFailed: previous });
    });

    it('revokes it when the device is deleted, and still deletes when that fails', async () => {
      const { controller, provisioning, registry } = setup();
      registry.findMqttProvisioning.mockResolvedValue(previous);

      await expect(controller.remove(4)).resolves.toEqual({ deleted: true, revokeFailed: null });
      expect(provisioning.revoke).toHaveBeenCalledWith(expect.objectContaining(previous));
      expect(registry.delete).toHaveBeenCalledWith(4);

      provisioning.revoke.mockRejectedValue(new Error('down'));
      await expect(controller.remove(4)).resolves.toEqual({ deleted: true, revokeFailed: previous });
      expect(registry.delete).toHaveBeenCalledTimes(2);
    });

    it('deletes a device without a provisioned identity without touching the broker', async () => {
      const { controller, provisioning } = setup();
      await expect(controller.remove(4)).resolves.toEqual({ deleted: true, revokeFailed: null });
      expect(provisioning.revoke).not.toHaveBeenCalled();
    });
  });
});
