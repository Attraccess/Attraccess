import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { PluginStorageUniqueViolation } from '@attraccess/plugins-backend-sdk';
import { ShellyController } from './controller';

describe('ShellyController ATT-498 device info and auth', () => {
  const registry = {
    findById: jest.fn(),
    findByIp: jest.fn(),
    create: jest.fn(),
    updateProbe: jest.fn(),
    updateAuthState: jest.fn(),
  };
  const probe = { probe: jest.fn() };
  const discovery = { discover: jest.fn() };
  const deviceApi = {
    getDeviceInfo: jest.fn(),
    setAdminPassword: jest.fn(),
  };
  const credentials = {
    callDevice: jest.fn(),
    encrypt: jest.fn(),
    store: jest.fn(),
  };
  let controller: ShellyController;

  beforeEach(() => {
    jest.resetAllMocks();
    credentials.callDevice.mockImplementation((device, call) =>
      call({ ipAddress: device.ipAddress, generation: device.generation }),
    );
    credentials.encrypt.mockReturnValue({ encrypted: 'cipher', username: 'admin' });
    controller = new ShellyController(
      registry as never,
      probe as never,
      discovery as never,
      deviceApi as never,
      {} as never,
      credentials as never,
      {} as never,
      {} as never,
    );
  });

  it('returns device status and config for a registered device', async () => {
    registry.findById.mockResolvedValue({ id: 1, ipAddress: '192.168.1.20', generation: 2 });
    deviceApi.getDeviceInfo.mockResolvedValue({
      generation: 2,
      status: { ok: true },
      config: { name: 'Relay' },
      fetchedAt: 'now',
    });

    await expect(controller.info(1)).resolves.toEqual({
      generation: 2,
      status: { ok: true },
      config: { name: 'Relay' },
      fetchedAt: 'now',
    });
    expect(deviceApi.getDeviceInfo).toHaveBeenCalledWith({ ipAddress: '192.168.1.20', generation: 2 });
  });

  it('writes to the record that is left when finding out the generation merged two', async () => {
    const before = { id: 2, ipAddress: '192.168.1.21', generation: null };
    const kept = { id: 1, ipAddress: '192.168.1.21', generation: 2, authState: 'required' };
    registry.findById.mockImplementation(async (id) => (id === 2 ? before : kept));
    probe.probe.mockResolvedValue({ generation: 2, model: null, authState: 'required', hardwareId: 'A8032ABE5434' });
    registry.updateProbe.mockResolvedValue(1);
    deviceApi.getDeviceInfo.mockResolvedValue({ generation: 2, authChallenged: false });

    await expect(controller.setAuth(2, { password: 'secret' })).resolves.toBe(kept);
    expect(credentials.store).toHaveBeenCalledWith(1, expect.anything());
    await controller.info(2);
    expect(registry.updateAuthState).toHaveBeenCalledWith(1, 'none');
  });

  it('sets the admin password with the stored one and stores the new one', async () => {
    const updated = { id: 1, ipAddress: '192.168.1.21', generation: 1, authState: 'required' };
    registry.findById
      .mockResolvedValueOnce({ id: 1, ipAddress: '192.168.1.21', generation: 1 })
      .mockResolvedValueOnce(updated);
    credentials.callDevice.mockImplementation((device, call) =>
      call({ ipAddress: device.ipAddress, generation: device.generation, username: 'admin', currentPassword: 'old' }),
    );

    await expect(controller.setAuth(1, { password: ' secret ' })).resolves.toBe(updated);
    expect(credentials.encrypt).toHaveBeenCalledWith('secret');
    expect(deviceApi.setAdminPassword).toHaveBeenCalledWith({
      ipAddress: '192.168.1.21',
      generation: 1,
      username: 'admin',
      currentPassword: 'old',
      password: 'secret',
    });
    expect(credentials.store).toHaveBeenCalledWith(1, { encrypted: 'cipher', username: 'admin' });
  });

  it('throws not found for missing devices', async () => {
    registry.findById.mockResolvedValue(null);

    await expect(controller.info(404)).rejects.toBeInstanceOf(NotFoundException);
  });
  it('validates manual registration and persists successful probe metadata', async () => {
    await expect(controller.add({ ipAddress: ' ' })).rejects.toBeInstanceOf(BadRequestException);
    registry.findByIp.mockResolvedValueOnce({ id: 1 });
    await expect(controller.add({ ipAddress: '192.0.2.7' })).rejects.toBeInstanceOf(ConflictException);
    probe.probe.mockResolvedValue({ generation: 2, model: 'Plus1', authState: 'none' });
    registry.create.mockImplementation(async (value) => ({ id: 7, ...value }));
    await expect(controller.add({ ipAddress: ' 192.0.2.7 ', name: ' Workshop ' })).resolves.toMatchObject({
      id: 7,
      name: 'Workshop',
      ipAddress: '192.0.2.7',
      generation: 2,
      model: 'Plus1',
      authState: 'none',
      lastProbeError: null,
    });
    expect(probe.probe).toHaveBeenCalledWith('192.0.2.7');
  });

  it('keeps an offline manual registration so it can be re-probed later', async () => {
    probe.probe.mockRejectedValue(new Error('Timed out'));
    registry.create.mockImplementation(async (value) => ({ id: 7, ...value }));
    await expect(controller.add({ ipAddress: '192.0.2.7' })).resolves.toMatchObject({
      name: '192.0.2.7',
      generation: null,
      model: null,
      authState: 'unknown',
      lastProbeError: 'Timed out',
      lastProbeAt: expect.any(String),
    });
  });

  it('retains known metadata on failed re-probes and replaces it after recovery', async () => {
    const device = { id: 7, ipAddress: '192.0.2.7', generation: 1, model: 'Relay', authState: 'required' };
    registry.findById.mockResolvedValue(device);
    probe.probe
      .mockRejectedValueOnce(new Error('Offline'))
      .mockResolvedValueOnce({ generation: 2, model: 'Plus1', authState: 'none' });
    await expect(controller.reprobe(7)).resolves.toBe(device);
    expect(registry.updateProbe).toHaveBeenLastCalledWith(7, {
      generation: 1,
      model: 'Relay',
      authState: 'required',
      lastProbeAt: expect.any(String),
      lastProbeError: 'Offline',
    });
    await controller.reprobe(7);
    expect(registry.updateProbe).toHaveBeenLastCalledWith(7, {
      generation: 2,
      model: 'Plus1',
      authState: 'none',
      lastProbeAt: expect.any(String),
      lastProbeError: null,
    });
    registry.findById.mockResolvedValue(null);
    await expect(controller.reprobe(7)).rejects.toBeInstanceOf(NotFoundException);
  });
  it('answers 409 when a concurrent add of the same address wins the unique key', async () => {
    registry.findByIp.mockResolvedValue(null);
    probe.probe.mockResolvedValue({ ok: false, error: 'offline' });
    registry.create.mockRejectedValue(new PluginStorageUniqueViolation());

    await expect(controller.add({ ipAddress: '10.0.0.9' })).rejects.toThrow(
      new ConflictException('a device with IP 10.0.0.9 already exists'),
    );
  });
});
