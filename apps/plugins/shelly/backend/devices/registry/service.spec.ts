import {
  createInMemoryPluginStorage,
  PluginStorageUniqueViolation,
  type PluginContext,
} from '@attraccess/plugins-backend-sdk';
import { DeviceRegistryService, toPublicDevice, type DeviceProbeFields } from './service';
import { shellyStorage } from './storage';

const probe = (overrides: Partial<DeviceProbeFields> = {}): DeviceProbeFields => ({
  generation: 2,
  model: 'SNSW-001P16EU',
  authState: 'none',
  lastProbeAt: '2026-01-01T00:00:00.000Z',
  lastProbeError: null,
  ...overrides,
});

function setup() {
  const fake = createInMemoryPluginStorage(shellyStorage);
  const open = jest.spyOn(fake.storage, 'open');
  const context = { storage: fake.storage } as unknown as PluginContext;
  return { registry: new DeviceRegistryService(context), open, rows: () => fake.rows('devices') };
}

describe('DeviceRegistryService', () => {
  it('opens the storage only on first use, then reuses it', async () => {
    const { registry, open } = setup();
    expect(open).not.toHaveBeenCalled();
    await registry.list();
    await registry.findById(1);
    expect(open).toHaveBeenCalledTimes(1);
    expect(open).toHaveBeenCalledWith(shellyStorage);
  });

  it('adds a device with its probe fields and finds it by id and address', async () => {
    const { registry } = setup();
    const created = await registry.create({ name: 'Lathe', ipAddress: '192.168.1.20', ...probe() });
    expect(created).toMatchObject({
      id: expect.any(Number),
      name: 'Lathe',
      ipAddress: '192.168.1.20',
      generation: 2,
      model: 'SNSW-001P16EU',
      authState: 'none',
      lastProbeError: null,
    });
    expect(created.createdAt).toBe(created.updatedAt);
    expect(await registry.findById(created.id)).toEqual(created);
    expect(await registry.findByIp('192.168.1.20')).toEqual(created);
    expect(await registry.findByIp('192.168.1.21')).toBeNull();
    expect(await registry.findById(created.id + 1)).toBeNull();
  });

  it('refuses a second device on the same address with a unique violation', async () => {
    const { registry } = setup();
    await registry.create({ name: 'First', ipAddress: '10.0.0.5', ...probe() });
    await expect(registry.create({ name: 'Second', ipAddress: '10.0.0.5', ...probe() })).rejects.toBeInstanceOf(
      PluginStorageUniqueViolation,
    );
    expect((await registry.list()).map((device) => device.name)).toEqual(['First']);
  });

  it('lets exactly one of two concurrent adds of the same address win', async () => {
    const { registry } = setup();
    const results = await Promise.allSettled([
      registry.create({ name: 'A', ipAddress: '10.0.0.6', ...probe() }),
      registry.create({ name: 'B', ipAddress: '10.0.0.6', ...probe() }),
    ]);
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    const [rejected] = results.filter((result) => result.status === 'rejected');
    expect((rejected as PromiseRejectedResult).reason).toBeInstanceOf(PluginStorageUniqueViolation);
    expect(await registry.list()).toHaveLength(1);
  });

  it('stores a name, model and probe error longer than 255 characters', async () => {
    const { registry } = setup();
    // The name is entered by an operator, the model reported by the device and the error built from the address
    // and the failure: none is length-checked, and the legacy columns are unbounded.
    const long = (prefix: string) => `${prefix}${'x'.repeat(300)}`;
    const created = await registry.create({
      name: long('name-'),
      ipAddress: '10.0.0.7',
      ...probe({ model: long('model-'), lastProbeError: long('probe failed: ') }),
    });
    expect(await registry.findById(created.id)).toMatchObject({
      name: long('name-'),
      model: long('model-'),
      lastProbeError: long('probe failed: '),
    });
  });

  it('records a re-probe and an auth change and moves updatedAt', async () => {
    jest.useFakeTimers({ now: new Date('2026-01-01T00:00:00.000Z') });
    try {
      const { registry } = setup();
      const created = await registry.create({ name: 'Mill', ipAddress: '10.0.0.8', ...probe() });
      jest.setSystemTime(new Date('2026-01-01T00:05:00.000Z'));
      await registry.updateProbe(
        created.id,
        probe({ generation: null, model: null, authState: 'unknown', lastProbeError: 'timeout' }),
      );
      expect(await registry.findById(created.id)).toMatchObject({
        generation: null,
        model: null,
        authState: 'unknown',
        lastProbeError: 'timeout',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:05:00.000Z',
      });
      jest.setSystemTime(new Date('2026-01-01T00:10:00.000Z'));
      await registry.updateAuthState(created.id, 'required');
      expect(await registry.findById(created.id)).toMatchObject({
        authState: 'required',
        updatedAt: '2026-01-01T00:10:00.000Z',
      });
    } finally {
      jest.useRealTimers();
    }
  });

  it('lists by creation time, then id, and deletes a device', async () => {
    jest.useFakeTimers({ now: new Date('2026-01-01T00:00:00.000Z') });
    try {
      const { registry } = setup();
      const late = await registry.create({ name: 'Late', ipAddress: '10.0.0.9', ...probe() });
      jest.setSystemTime(new Date('2025-12-31T00:00:00.000Z'));
      const early = await registry.create({ name: 'Early', ipAddress: '10.0.0.10', ...probe() });
      const sameTime = await registry.create({ name: 'Same', ipAddress: '10.0.0.11', ...probe() });
      expect((await registry.list()).map((device) => device.id)).toEqual([early.id, sameTime.id, late.id]);
      await registry.delete(early.id);
      expect((await registry.list()).map((device) => device.id)).toEqual([sameTime.id, late.id]);
      // Deleting a missing device is a no-op.
      await registry.delete(early.id);
      expect(await registry.list()).toHaveLength(2);
    } finally {
      jest.useRealTimers();
    }
  });

  describe('admin password', () => {
    const stored = { encrypted: 'ciphertext-1', username: 'admin' };

    it('reports a device without a stored password as missing and exposes no credential column', async () => {
      const { registry } = setup();
      const created = await registry.create({ name: 'Lathe', ipAddress: '10.0.1.1', ...probe() });
      expect(created.adminPasswordState).toBe('missing');
      for (const device of [created, await registry.findById(created.id), ...(await registry.list())]) {
        expect(Object.keys(device ?? {})).not.toEqual(
          expect.arrayContaining([expect.stringMatching(/adminPasswordEncrypted|adminUsername|adminPasswordStatus/)]),
        );
        expect(JSON.stringify(device)).not.toContain('ciphertext');
      }
      expect(await registry.findAdminPassword(created.id)).toBeNull();
    });

    it('creates a device with a verified password and hands the ciphertext out only server-side', async () => {
      const { registry, rows } = setup();
      const created = await registry.create({
        name: 'Mill',
        ipAddress: '10.0.1.2',
        ...probe({ authState: 'required' }),
        adminPassword: stored,
      });
      expect(created.adminPasswordState).toBe('stored');
      expect(JSON.stringify(await registry.list())).not.toContain('ciphertext-1');
      expect(await registry.findAdminPassword(created.id)).toEqual(stored);
      expect(rows()[0]).toMatchObject({ adminPasswordEncrypted: 'ciphertext-1', adminPasswordStatus: 'stored' });
    });

    it('stores a password, then drops it when the device rejects it, until a new one is stored', async () => {
      const { registry, rows } = setup();
      const created = await registry.create({ name: 'Saw', ipAddress: '10.0.1.3', ...probe() });
      await registry.saveAdminPassword(created.id, stored);
      expect(await registry.findById(created.id)).toMatchObject({
        authState: 'required',
        adminPasswordState: 'stored',
      });

      await registry.markAdminPasswordRejected(created.id, 'ciphertext-1');
      expect((await registry.findById(created.id))?.adminPasswordState).toBe('rejected');
      expect(await registry.findAdminPassword(created.id)).toBeNull();
      expect(rows()[0]).toMatchObject({ adminPasswordEncrypted: null, adminPasswordStatus: 'rejected' });

      await registry.saveAdminPassword(created.id, { encrypted: 'ciphertext-2', username: 'admin' });
      expect((await registry.findById(created.id))?.adminPasswordState).toBe('stored');
      expect(await registry.findAdminPassword(created.id)).toEqual({ encrypted: 'ciphertext-2', username: 'admin' });
    });

    it('drops the stored password once the device is seen without auth, so a later password reads as missing', async () => {
      const { registry, rows } = setup();
      const reset = await registry.create({ name: 'Drill', ipAddress: '10.0.1.4', ...probe() });
      await registry.saveAdminPassword(reset.id, stored);
      await registry.updateProbe(reset.id, probe({ authState: 'none' }));
      expect(await registry.findById(reset.id)).toMatchObject({ authState: 'none', adminPasswordState: 'missing' });
      expect(rows()[0]).toMatchObject({ adminPasswordEncrypted: null, adminUsername: null, adminPasswordStatus: null });

      // Auth turned on again outside Attraccess: the device is locked until its password is stored.
      await registry.updateAuthState(reset.id, 'required');
      expect((await registry.findById(reset.id))?.adminPasswordState).toBe('missing');

      const open = await registry.create({ name: 'Press', ipAddress: '10.0.1.5', ...probe() });
      await registry.saveAdminPassword(open.id, stored);
      await registry.updateAuthState(open.id, 'none');
      expect(await registry.findAdminPassword(open.id)).toBeNull();

      const offline = await registry.create({ name: 'Lathe', ipAddress: '10.0.1.6', ...probe() });
      await registry.saveAdminPassword(offline.id, stored);
      await registry.updateProbe(offline.id, probe({ authState: 'unknown', lastProbeError: 'timeout' }));
      expect(await registry.findAdminPassword(offline.id)).toEqual(stored);
    });

    it('keeps a newer password when a call that sent the old one is refused afterwards', async () => {
      const { registry } = setup();
      const created = await registry.create({ name: 'Mill', ipAddress: '10.0.1.7', ...probe() });
      await registry.saveAdminPassword(created.id, stored);
      // Change password stored ciphertext-2 while a slow call with ciphertext-1 was still running.
      await registry.saveAdminPassword(created.id, { encrypted: 'ciphertext-2', username: 'admin' });
      await registry.markAdminPasswordRejected(created.id, 'ciphertext-1');
      expect((await registry.findById(created.id))?.adminPasswordState).toBe('stored');
      expect(await registry.findAdminPassword(created.id)).toEqual({ encrypted: 'ciphertext-2', username: 'admin' });
    });

    it('drops the stored password when a probe finds another generation at the address', async () => {
      const { registry } = setup();
      const created = await registry.create({ name: 'Router', ipAddress: '10.0.1.8', ...probe({ generation: 2 }) });
      await registry.saveAdminPassword(created.id, stored);
      await registry.updateProbe(created.id, probe({ generation: 2, authState: 'required' }));
      expect(await registry.findAdminPassword(created.id)).toEqual(stored);

      await registry.updateProbe(created.id, probe({ generation: 1, authState: 'required' }));
      expect(await registry.findById(created.id)).toMatchObject({ generation: 1, adminPasswordState: 'missing' });
      expect(await registry.findAdminPassword(created.id)).toBeNull();
    });

    it('treats a ciphertext without the stored status as missing', () => {
      expect(
        toPublicDevice({
          ...probe(),
          id: 1,
          name: 'x',
          ipAddress: '10.0.0.1',
          createdAt: '',
          updatedAt: '',
          adminPasswordEncrypted: 'c',
          adminUsername: null,
          adminPasswordStatus: null,
          mqttProvisionedServerId: null,
          mqttProvisionedUsername: null,
        }).adminPasswordState,
      ).toBe('missing');
    });
  });

  describe('MQTT provisioning metadata', () => {
    it('records and forgets the broker user, and keeps it off the public device', async () => {
      const { registry, rows } = setup();
      const created = await registry.create({ name: 'Relay', ipAddress: '10.0.2.1', ...probe() });
      expect(await registry.findMqttProvisioning(created.id)).toBeNull();

      await registry.saveMqttProvisioning(created.id, { mqttServerId: 3, username: 'shelly-shellypro1-abc' });
      expect(await registry.findMqttProvisioning(created.id)).toEqual({
        mqttServerId: 3,
        username: 'shelly-shellypro1-abc',
      });
      expect(rows()[0]).toMatchObject({ mqttProvisionedServerId: 3, mqttProvisionedUsername: 'shelly-shellypro1-abc' });
      expect(Object.keys((await registry.findById(created.id)) ?? {})).not.toEqual(
        expect.arrayContaining([expect.stringMatching(/mqttProvisioned/)]),
      );

      await registry.saveMqttProvisioning(created.id, null);
      expect(await registry.findMqttProvisioning(created.id)).toBeNull();
    });

    it('tells whether another record holds the same broker user', async () => {
      const { registry } = setup();
      const first = await registry.create({ name: 'Old IP', ipAddress: '10.0.2.1', ...probe() });
      const second = await registry.create({ name: 'New IP', ipAddress: '10.0.2.2', ...probe() });
      const user = { mqttServerId: 3, username: 'shelly-shellypro1-abc' };
      await registry.saveMqttProvisioning(first.id, user);

      expect(await registry.isMqttProvisioningHeldElsewhere(first.id, user)).toBe(false);
      expect(await registry.isMqttProvisioningHeldElsewhere(second.id, user)).toBe(true);
      expect(await registry.isMqttProvisioningHeldElsewhere(second.id, { ...user, mqttServerId: 4 })).toBe(false);
    });
  });
});
