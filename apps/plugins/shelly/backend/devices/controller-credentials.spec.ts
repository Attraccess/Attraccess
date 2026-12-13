// The stored admin password, end to end through the controller: a real registry on in-memory plugin storage and the
// real credentials service, with the device calls mocked.
import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  InternalServerErrorException,
} from '@nestjs/common';
import { createInMemoryPluginStorage, type PluginContext } from '@attraccess/plugins-backend-sdk';
import { ShellyUnauthorizedError } from '../communication/http-client';
import { ShellyController } from './controller';
import { DeviceCredentialsService } from './credentials/service';
import { AddressClaims } from './discovery/address-claims';
import { DeviceRegistryService } from './registry/service';
import { shellyStorage } from './registry/storage';

const PASSWORD = 'correct horse';

function setup() {
  const fake = createInMemoryPluginStorage(shellyStorage);
  const secrets = {
    encrypt: (plain: string) => `enc(${Buffer.from(plain).toString('base64')})`,
    decrypt: (cipher: string) => {
      const match = /^enc\((.*)\)$/.exec(cipher);
      if (!match) throw new Error('bad tag');
      return Buffer.from(match[1], 'base64').toString();
    },
  };
  const context = { storage: fake.storage, persistence: fake.persistence, secrets } as unknown as PluginContext;
  const registry = new DeviceRegistryService(context);
  const probe = { probe: jest.fn() };
  const deviceApi = { getDeviceInfo: jest.fn(), setAdminPassword: jest.fn(), verifyAdminPassword: jest.fn() };
  const firmware = { getStatus: jest.fn(), startUpdate: jest.fn() };
  const credentials = new DeviceCredentialsService(context, registry, deviceApi as never);
  const controller = new ShellyController(
    registry,
    probe as never,
    {} as never,
    deviceApi as never,
    firmware as never,
    credentials,
    {} as never,
    new AddressClaims(context, registry, probe as never),
  );
  const rows = () => fake.rows('devices');
  return { controller, registry, probe, deviceApi, firmware, rows, secrets };
}

const PROTECTED = { generation: 2, model: 'SNSW-001P16EU', authState: 'required' as const };
const OPEN = { generation: 2, model: 'SNSW-001P16EU', authState: 'none' as const };

async function protectedDevice(env: ReturnType<typeof setup>, ipAddress = '192.168.1.50') {
  env.probe.probe.mockResolvedValue(PROTECTED);
  return env.controller.add({ ipAddress });
}

async function unlocked(env: ReturnType<typeof setup>) {
  const device = await protectedDevice(env);
  env.deviceApi.verifyAdminPassword.mockResolvedValue('verified');
  await env.controller.storeCredentials(device.id, { password: PASSWORD });
  return device;
}

describe('ShellyController stored admin password', () => {
  describe('POST devices/:id/credentials', () => {
    it('verifies the password against the device, then stores only its ciphertext', async () => {
      const env = setup();
      const device = await protectedDevice(env);
      expect(device.adminPasswordState).toBe('missing');
      env.deviceApi.verifyAdminPassword.mockResolvedValue('verified');

      const stored = await env.controller.storeCredentials(device.id, { password: PASSWORD });

      expect(stored).toMatchObject({ authState: 'required', adminPasswordState: 'stored' });
      expect(JSON.stringify(stored)).not.toContain(PASSWORD);
      expect(JSON.stringify(stored)).not.toContain('enc(');
      expect(env.deviceApi.verifyAdminPassword).toHaveBeenCalledWith({
        ipAddress: '192.168.1.50',
        generation: 2,
        username: 'admin',
        currentPassword: PASSWORD,
      });
      const [row] = env.rows();
      expect(row.adminPasswordEncrypted).toMatch(/^enc\(/);
      expect(JSON.stringify(row)).not.toContain(PASSWORD);
    });

    it('refuses a wrong password with a 400 and stores nothing', async () => {
      const env = setup();
      const device = await protectedDevice(env);
      env.deviceApi.verifyAdminPassword.mockRejectedValue(new ShellyUnauthorizedError('http://x/rpc', true));

      await expect(env.controller.storeCredentials(device.id, { password: 'wrong' })).rejects.toBeInstanceOf(
        BadRequestException,
      );
      expect(env.rows()[0]).toMatchObject({ adminPasswordEncrypted: null, adminPasswordStatus: null });
    });

    it('answers 502 and stores nothing when the device is unreachable', async () => {
      const env = setup();
      const device = await protectedDevice(env);
      env.probe.probe.mockRejectedValue(new Error('connect EHOSTUNREACH'));

      await expect(env.controller.storeCredentials(device.id, { password: PASSWORD })).rejects.toBeInstanceOf(
        BadGatewayException,
      );
      expect(env.deviceApi.verifyAdminPassword).not.toHaveBeenCalled();
      expect(env.rows()[0].adminPasswordEncrypted).toBeNull();
    });

    it('stores nothing for a device that no longer requires auth (factory reset)', async () => {
      const env = setup();
      const device = await protectedDevice(env);
      env.probe.probe.mockResolvedValue(OPEN);

      await expect(env.controller.storeCredentials(device.id, { password: PASSWORD })).resolves.toMatchObject({
        authState: 'none',
        adminPasswordState: 'missing',
      });
      expect(env.deviceApi.verifyAdminPassword).not.toHaveBeenCalled();
      expect(env.rows()[0].adminPasswordEncrypted).toBeNull();
    });

    it('marks the device open when the device answers without asking for the password', async () => {
      const env = setup();
      const device = await protectedDevice(env);
      env.deviceApi.verifyAdminPassword.mockResolvedValue('not-required');

      await expect(env.controller.storeCredentials(device.id, { password: PASSWORD })).resolves.toMatchObject({
        authState: 'none',
        adminPasswordState: 'missing',
      });
    });

    it('checks and stores an existing password exactly as typed, surrounding spaces included', async () => {
      const env = setup();
      const device = await protectedDevice(env);
      env.deviceApi.verifyAdminPassword.mockResolvedValue('verified');

      await env.controller.storeCredentials(device.id, { password: ` ${PASSWORD} ` });

      expect(env.deviceApi.verifyAdminPassword).toHaveBeenCalledWith(
        expect.objectContaining({ currentPassword: ` ${PASSWORD} ` }),
      );
      env.deviceApi.getDeviceInfo.mockResolvedValue({});
      await env.controller.info(device.id);
      expect(env.deviceApi.getDeviceInfo).toHaveBeenCalledWith(
        expect.objectContaining({ currentPassword: ` ${PASSWORD} ` }),
      );
    });

    it('requires a password', async () => {
      const env = setup();
      const device = await protectedDevice(env);
      await expect(env.controller.storeCredentials(device.id, { password: ' ' })).rejects.toBeInstanceOf(
        BadRequestException,
      );
    });
  });

  describe('authenticated device calls', () => {
    const credentials = { username: 'admin', currentPassword: PASSWORD };

    it('uses the stored password for info, firmware status, the overview and the update', async () => {
      const env = setup();
      const device = await unlocked(env);
      env.deviceApi.getDeviceInfo.mockResolvedValue({ generation: 2 });
      env.firmware.getStatus.mockResolvedValue({ generation: 2, hasUpdate: false });

      await env.controller.info(device.id);
      await env.controller.firmwareStatus(device.id);
      await expect(env.controller.firmwareOverview()).resolves.toEqual([
        { deviceId: device.id, status: { generation: 2, hasUpdate: false }, error: null },
      ]);
      await env.controller.startFirmwareUpdate(device.id, { stage: 'beta' });

      const target = { ipAddress: '192.168.1.50', generation: 2, ...credentials };
      expect(env.deviceApi.getDeviceInfo).toHaveBeenCalledWith(target);
      expect(env.firmware.getStatus).toHaveBeenNthCalledWith(1, target);
      expect(env.firmware.getStatus).toHaveBeenNthCalledWith(2, target);
      expect(env.firmware.startUpdate).toHaveBeenCalledWith(target, 'beta');
    });

    it('refuses every call for a protected device without a stored password, without contacting it', async () => {
      const env = setup();
      const device = await protectedDevice(env);

      await expect(env.controller.info(device.id)).rejects.toBeInstanceOf(ConflictException);
      await expect(env.controller.firmwareStatus(device.id)).rejects.toBeInstanceOf(ConflictException);
      await expect(env.controller.startFirmwareUpdate(device.id, {})).rejects.toBeInstanceOf(ConflictException);
      await expect(env.controller.setAuth(device.id, { password: 'new' })).rejects.toBeInstanceOf(ConflictException);
      const [entry] = await env.controller.firmwareOverview();
      expect(entry).toMatchObject({ deviceId: device.id, status: null, error: expect.stringContaining('Store') });
      expect(env.deviceApi.getDeviceInfo).not.toHaveBeenCalled();
      expect(env.deviceApi.setAdminPassword).not.toHaveBeenCalled();
      expect(env.firmware.getStatus).not.toHaveBeenCalled();
      expect(env.firmware.startUpdate).not.toHaveBeenCalled();
    });

    it('drops the stored password when the protected info read is no longer challenged', async () => {
      const env = setup();
      const device = await unlocked(env);
      env.deviceApi.getDeviceInfo.mockResolvedValue({ generation: 2, status: {}, config: {}, authChallenged: false });

      await expect(env.controller.info(device.id)).resolves.not.toHaveProperty('authChallenged');
      expect(await env.registry.findById(device.id)).toMatchObject({ authState: 'none' });
      expect(env.rows()[0].adminPasswordEncrypted).toBeNull();
    });

    it('keeps the stored password when the info read was challenged', async () => {
      const env = setup();
      const device = await unlocked(env);
      env.deviceApi.getDeviceInfo.mockResolvedValue({ generation: 2, status: {}, config: {}, authChallenged: true });

      await env.controller.info(device.id);
      expect(await env.registry.findById(device.id)).toMatchObject({
        authState: 'required',
        adminPasswordState: 'stored',
      });
    });

    it('marks the stored password rejected when the device answers 401, and stops using it', async () => {
      const env = setup();
      const device = await unlocked(env);
      env.deviceApi.getDeviceInfo.mockRejectedValueOnce(new ShellyUnauthorizedError('http://x/rpc', true));

      await expect(env.controller.info(device.id)).rejects.toThrow('rejected the stored admin password');
      expect((await env.registry.findById(device.id))?.adminPasswordState).toBe('rejected');
      expect(env.rows()[0].adminPasswordEncrypted).toBeNull();

      await expect(env.controller.info(device.id)).rejects.toBeInstanceOf(ConflictException);
      expect(env.deviceApi.getDeviceInfo).toHaveBeenCalledTimes(1);
    });

    it('marks the password rejected through the firmware overview as well', async () => {
      const env = setup();
      const device = await unlocked(env);
      env.firmware.getStatus.mockRejectedValue(new ShellyUnauthorizedError('http://x/rpc', true));

      const [entry] = await env.controller.firmwareOverview();
      expect(entry.error).toContain('rejected the stored admin password');
      expect((await env.registry.findById(device.id))?.adminPasswordState).toBe('rejected');
    });

    it.each([
      ['change password', (env: ReturnType<typeof setup>, id: number) => env.controller.setAuth(id, { password: 'n' })],
      ['firmware status', (env: ReturnType<typeof setup>, id: number) => env.controller.firmwareStatus(id)],
      ['firmware update', (env: ReturnType<typeof setup>, id: number) => env.controller.startFirmwareUpdate(id, {})],
    ])('marks the stored password rejected when the device answers 401 to %s', async (_label, call) => {
      const env = setup();
      const device = await unlocked(env);
      const refused = new ShellyUnauthorizedError('http://x/rpc', true);
      env.deviceApi.setAdminPassword.mockRejectedValue(refused);
      env.firmware.getStatus.mockRejectedValue(refused);
      env.firmware.startUpdate.mockRejectedValue(refused);

      await expect(call(env, device.id)).rejects.toBeInstanceOf(ConflictException);
      expect((await env.registry.findById(device.id))?.adminPasswordState).toBe('rejected');
    });

    it('keeps a password stored while a call with the old one was running', async () => {
      const env = setup();
      const device = await unlocked(env);
      // The overview call is slow; meanwhile the password is changed, then the device refuses the old one.
      env.firmware.getStatus.mockImplementationOnce(async () => {
        await env.registry.saveAdminPassword(device.id, {
          encrypted: env.secrets.encrypt('changed meanwhile'),
          username: 'admin',
        });
        throw new ShellyUnauthorizedError('http://x/rpc', true);
      });

      const [entry] = await env.controller.firmwareOverview();
      expect(entry.error).toContain('rejected the stored admin password');
      expect((await env.registry.findById(device.id))?.adminPasswordState).toBe('stored');
      env.deviceApi.getDeviceInfo.mockResolvedValue({});
      await env.controller.info(device.id);
      expect(env.deviceApi.getDeviceInfo).toHaveBeenCalledWith(
        expect.objectContaining({ currentPassword: 'changed meanwhile' }),
      );
    });

    it('answers 409, not 500, for a password that can no longer be decrypted, and drops it', async () => {
      const env = setup();
      const device = await unlocked(env);
      await env.registry.saveAdminPassword(device.id, { encrypted: 'garbage', username: 'admin' });

      const result = env.controller.info(device.id);
      await expect(result).rejects.toBeInstanceOf(ConflictException);
      await expect(result).rejects.toThrow('can no longer be decrypted');
      expect((await env.registry.findById(device.id))?.adminPasswordState).toBe('rejected');
      expect(env.rows()[0].adminPasswordEncrypted).toBeNull();
      expect(env.deviceApi.getDeviceInfo).not.toHaveBeenCalled();
    });

    it('keeps unreachable devices a 502', async () => {
      const env = setup();
      const device = await unlocked(env);
      env.deviceApi.getDeviceInfo.mockRejectedValue(new Error('connect ETIMEDOUT'));
      await expect(env.controller.info(device.id)).rejects.toBeInstanceOf(BadGatewayException);
      expect((await env.registry.findById(device.id))?.adminPasswordState).toBe('stored');
    });
  });

  describe('POST devices/:id/auth (change password)', () => {
    it('authenticates with the stored password and stores the new one', async () => {
      const env = setup();
      const device = await unlocked(env);

      await expect(env.controller.setAuth(device.id, { password: 'next secret' })).resolves.toMatchObject({
        adminPasswordState: 'stored',
      });
      expect(env.deviceApi.setAdminPassword).toHaveBeenCalledWith({
        ipAddress: '192.168.1.50',
        generation: 2,
        username: 'admin',
        currentPassword: PASSWORD,
        password: 'next secret',
      });
      env.deviceApi.getDeviceInfo.mockResolvedValue({});
      await env.controller.info(device.id);
      expect(env.deviceApi.getDeviceInfo).toHaveBeenCalledWith(
        expect.objectContaining({ currentPassword: 'next secret' }),
      );
    });

    it('sets and stores a password on a device that had no auth', async () => {
      const env = setup();
      env.probe.probe.mockResolvedValue(OPEN);
      const device = await env.controller.add({ ipAddress: '192.168.1.51' });

      await expect(env.controller.setAuth(device.id, { password: 'first' })).resolves.toMatchObject({
        authState: 'required',
        adminPasswordState: 'stored',
      });
      expect(env.deviceApi.setAdminPassword).toHaveBeenCalledWith({
        ipAddress: '192.168.1.51',
        generation: 2,
        password: 'first',
      });
    });

    it('never changes the device when the new password cannot be encrypted', async () => {
      const env = setup();
      const device = await unlocked(env);
      jest.spyOn(env.secrets, 'encrypt').mockImplementation(() => {
        throw new Error('no key');
      });

      await expect(env.controller.setAuth(device.id, { password: 'next' })).rejects.toBeInstanceOf(
        InternalServerErrorException,
      );
      expect(env.deviceApi.setAdminPassword).not.toHaveBeenCalled();
      expect((await env.registry.findById(device.id))?.adminPasswordState).toBe('stored');
    });

    it('sets and stores a password on a device whose auth state is unknown', async () => {
      const env = setup();
      const device = await env.registry.create({
        name: 'Unknown',
        ipAddress: '192.168.1.52',
        ...OPEN,
        authState: 'unknown',
        lastProbeAt: null,
        lastProbeError: null,
      });

      await expect(env.controller.setAuth(device.id, { password: 'first' })).resolves.toMatchObject({
        authState: 'required',
        adminPasswordState: 'stored',
      });
    });

    it('refuses an overlong password before anything happens', async () => {
      const env = setup();
      const device = await unlocked(env);
      await expect(env.controller.setAuth(device.id, { password: 'x'.repeat(257) })).rejects.toBeInstanceOf(
        BadRequestException,
      );
      await expect(env.controller.storeCredentials(device.id, { password: 'x'.repeat(257) })).rejects.toBeInstanceOf(
        BadRequestException,
      );
      expect(env.deviceApi.setAdminPassword).not.toHaveBeenCalled();
    });

    it('keeps the old stored password when the device refuses the change', async () => {
      const env = setup();
      const device = await unlocked(env);
      env.deviceApi.setAdminPassword.mockRejectedValue(new Error('HTTP 500'));

      await expect(env.controller.setAuth(device.id, { password: 'next' })).rejects.toBeInstanceOf(BadGatewayException);
      env.deviceApi.getDeviceInfo.mockResolvedValue({});
      await env.controller.info(device.id);
      expect(env.deviceApi.getDeviceInfo).toHaveBeenCalledWith(expect.objectContaining({ currentPassword: PASSWORD }));
    });
  });

  describe('POST devices (add by IP)', () => {
    it('verifies and stores a password given for a protected device', async () => {
      const env = setup();
      env.probe.probe.mockResolvedValue(PROTECTED);
      env.deviceApi.verifyAdminPassword.mockResolvedValue('verified');

      const device = await env.controller.add({ ipAddress: '192.168.1.60', adminPassword: PASSWORD });

      expect(device).toMatchObject({ authState: 'required', adminPasswordState: 'stored' });
      expect(JSON.stringify(device)).not.toContain(PASSWORD);
    });

    it('rejects the add and creates no row when the password is wrong', async () => {
      const env = setup();
      env.probe.probe.mockResolvedValue(PROTECTED);
      env.deviceApi.verifyAdminPassword.mockRejectedValue(new ShellyUnauthorizedError('http://x/rpc', true));

      await expect(env.controller.add({ ipAddress: '192.168.1.61', adminPassword: 'wrong' })).rejects.toBeInstanceOf(
        BadRequestException,
      );
      expect(env.rows()).toHaveLength(0);
    });

    it('rejects the add when a given password cannot be checked because the device is offline', async () => {
      const env = setup();
      env.probe.probe.mockRejectedValue(new Error('Timed out'));

      await expect(env.controller.add({ ipAddress: '192.168.1.62', adminPassword: PASSWORD })).rejects.toBeInstanceOf(
        BadGatewayException,
      );
      expect(env.rows()).toHaveLength(0);
    });

    it('adds a protected device without a password as missing', async () => {
      const env = setup();
      await expect(protectedDevice(env, '192.168.1.63')).resolves.toMatchObject({
        authState: 'required',
        adminPasswordState: 'missing',
      });
      expect(env.deviceApi.verifyAdminPassword).not.toHaveBeenCalled();
    });

    it('ignores a password for a device without auth', async () => {
      const env = setup();
      env.probe.probe.mockResolvedValue(OPEN);
      await expect(env.controller.add({ ipAddress: '192.168.1.64', adminPassword: PASSWORD })).resolves.toMatchObject({
        authState: 'none',
        adminPasswordState: 'missing',
      });
      expect(env.rows()[0].adminPasswordEncrypted).toBeNull();
    });

    it('refuses a non-string password', async () => {
      const env = setup();
      await expect(
        env.controller.add({ ipAddress: '192.168.1.65', adminPassword: 42 as never }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });
});
