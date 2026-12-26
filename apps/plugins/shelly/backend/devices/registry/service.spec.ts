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
  const context = { storage: fake.storage, persistence: fake.persistence } as unknown as PluginContext;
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
          hardwareId: null,
          components: null,
          zigbeeRadio: null,
          zigbeeDeviceId: null,
          zigbeeParts: null,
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

  describe('hardware identity', () => {
    const MAC = 'A8032ABE5434';
    const OTHER = '112233445566';
    const password = (encrypted: string) => ({ encrypted, username: 'admin' });
    const found = (ipAddress: string, overrides: Partial<DeviceProbeFields> = {}) => ({
      name: `Found at ${ipAddress}`,
      ipAddress,
      ...probe({ hardwareId: MAC, ...overrides }),
    });

    it('gives a known device its new address and keeps its name, password and what it has', async () => {
      const { registry } = setup();
      const locked = { authState: 'required' as const };
      const { device } = await registry.register({ ...found('10.0.3.1', locked), name: 'Saw' });
      await registry.saveAdminPassword(device.id, password('c1'));
      await registry.saveComponents(device.id, [
        { kind: 'switch', id: 0, states: ['on'], actions: ['on'], events: [] },
      ]);

      await expect(registry.register(found('10.0.3.2', locked))).resolves.toMatchObject({
        isNew: false,
        device: { id: device.id, name: 'Saw', ipAddress: '10.0.3.2' },
      });
      expect(await registry.list()).toHaveLength(1);
      expect(await registry.findAdminPassword(device.id)).toEqual(password('c1'));
      expect((await registry.findByHardwareId(MAC))?.components).toHaveLength(1);
    });

    it('takes the address from a device when another one answers there, and adds the other one', async () => {
      const { registry } = setup();
      const { device: saw } = await registry.register(found('10.0.3.1'));
      const { device: lathe, isNew } = await registry.register(found('10.0.3.1', { hardwareId: OTHER }));
      expect(isNew).toBe(true);
      expect(await registry.findById(saw.id)).toMatchObject({
        hardwareId: MAC,
        ipAddress: `unknown:${saw.id}`,
        lastProbeError: expect.stringContaining('Another Shelly answers at 10.0.3.1'),
      });
      expect(lathe).toMatchObject({ hardwareId: OTHER, ipAddress: '10.0.3.1' });
      // Two devices that swapped their addresses.
      await registry.register(found('10.0.3.2', { hardwareId: OTHER }));
      await registry.register(found('10.0.3.1'));
      expect((await registry.list()).map(({ id, ipAddress }) => [id, ipAddress])).toEqual([
        [saw.id, '10.0.3.1'],
        [lathe.id, '10.0.3.2'],
      ]);
    });

    it('learns who a device is from the first answer', async () => {
      const { registry } = setup();
      const old = await registry.create({ name: 'Old', ipAddress: '10.0.3.1', ...probe() });
      expect(old.hardwareId).toBeNull();
      expect(await registry.listIdentified()).toEqual([]);
      const { device, isNew } = await registry.register(found('10.0.3.1'));
      expect([device.id, device.name, isNew]).toEqual([old.id, 'Old', false]);
      expect((await registry.listIdentified()).map(({ hardwareId }) => hardwareId)).toEqual([MAC]);
      // An answer without one does not take it away.
      await registry.updateProbe(old.id, probe());
      expect((await registry.findById(old.id))?.hardwareId).toBe(MAC);
    });

    it.each([
      ['the older record', true],
      ['the newer record', false],
    ])('merges two records of one device without losing credentials only %s has', async (_name, olderHasThem) => {
      const { registry } = setup();
      const locked = probe({ authState: 'required' });
      const older = await registry.create({ name: 'Saw', ipAddress: '10.0.3.1', ...locked });
      const newer = await registry.create({ name: 'SNSW (10.0.3.2)', ipAddress: '10.0.3.2', ...locked });
      const rich = olderHasThem ? older : newer;
      await registry.saveAdminPassword(rich.id, password('c1'));
      await registry.saveMqttProvisioning(rich.id, { mqttServerId: 3, username: 'shelly-1' });
      await registry.updateProbe(older.id, { ...locked, hardwareId: MAC });
      const changed: number[] = [];
      registry.onChange((id) => changed.push(id));

      // The newer one answers last, so the device is at its address.
      expect(await registry.updateProbe(newer.id, { ...locked, hardwareId: MAC })).toBe(older.id);
      expect(await registry.list()).toEqual([
        expect.objectContaining({ id: older.id, name: 'Saw', ipAddress: '10.0.3.2', adminPasswordState: 'stored' }),
      ]);
      expect(await registry.findAdminPassword(older.id)).toEqual(password('c1'));
      expect(await registry.findMqttProvisioning(older.id)).toEqual({ mqttServerId: 3, username: 'shelly-1' });
      expect(changed).toEqual([newer.id, older.id]);
    });

    it('merges an unidentified record when a search finds the device there', async () => {
      const { registry } = setup();
      const { device: saw } = await registry.register({ ...found('10.0.3.1'), name: 'Saw' });
      await registry.create({ name: 'Again', ipAddress: '10.0.3.2', ...probe() });
      const { device, isNew } = await registry.register(found('10.0.3.2'));
      expect([device.id, device.name, device.ipAddress, isNew]).toEqual([saw.id, 'Saw', '10.0.3.2', false]);
      expect(await registry.list()).toHaveLength(1);
    });

    describe('when both records have credentials', () => {
      const locked = { authState: 'required' as const };

      async function twoRecords({ identifiedFirst = true, oldGeneration = 2 } = {}) {
        const { registry } = setup();
        const addSaw = async () => (await registry.register({ ...found('10.0.3.1', locked), name: 'Saw' })).device.id;
        const addOld = async () =>
          (
            await registry.create({
              name: 'Old',
              ipAddress: '10.0.3.2',
              ...probe({ ...locked, generation: oldGeneration }),
            })
          ).id;
        const [saw, old] = identifiedFirst
          ? [await addSaw(), await addOld()]
          : [await addOld(), await addSaw()].reverse();
        await registry.saveAdminPassword(old, password('of the old record'));
        await registry.saveMqttProvisioning(old, { mqttServerId: 4, username: 'old' });
        return { registry, saw, old };
      }

      it.each([true, false])('keeps those of the identified one (it is the older one: %s)', async (identifiedFirst) => {
        const { registry, saw, old } = await twoRecords({ identifiedFirst });
        await registry.saveAdminPassword(saw, password('of the saw'));
        await registry.saveMqttProvisioning(saw, { mqttServerId: 3, username: 'saw' });

        const kept = await registry.updateProbe(old, probe({ ...locked, hardwareId: MAC }));
        expect(kept).toBe(Math.min(saw, old));
        expect(await registry.list()).toEqual([
          expect.objectContaining({ id: kept, name: 'Saw', ipAddress: '10.0.3.2', hardwareId: MAC }),
        ]);
        expect(await registry.findAdminPassword(kept)).toEqual(password('of the saw'));
        expect(await registry.findMqttProvisioning(kept)).toEqual({ mqttServerId: 3, username: 'saw' });
      });

      it('takes the password of the other one when that of the identified one was rejected', async () => {
        const { registry, saw, old } = await twoRecords();
        await registry.saveAdminPassword(saw, password('wrong'));
        await registry.markAdminPasswordRejected(saw, 'wrong');
        await registry.updateProbe(old, probe({ ...locked, hardwareId: MAC }));
        expect(await registry.findAdminPassword(saw)).toEqual(password('of the old record'));
      });

      it('keeps the password of the identified one also when the other one was of another generation', async () => {
        const { registry, saw } = await twoRecords({ oldGeneration: 1 });
        await registry.saveAdminPassword(saw, password('of the saw'));
        await registry.register(found('10.0.3.2', locked));
        expect(await registry.findAdminPassword(saw)).toEqual(password('of the saw'));
      });

      it('never takes the password of a record of another generation', async () => {
        const { registry, saw, old } = await twoRecords({ oldGeneration: 1 });
        await registry.updateProbe(old, probe({ ...locked, hardwareId: MAC }));
        expect(await registry.findById(saw)).toMatchObject({ generation: 2, adminPasswordState: 'missing' });
      });
    });

    it('keeps the password of a device that moves, also when it says it needs none', async () => {
      const { registry } = setup();
      const { device } = await registry.register(found('10.0.3.1', { authState: 'required' }));
      await registry.saveAdminPassword(device.id, password('c1'));
      await registry.register(found('10.0.3.2', { authState: 'none' }));
      expect(await registry.findById(device.id)).toMatchObject({ ipAddress: '10.0.3.2', authState: 'none' });
      expect(await registry.findAdminPassword(device.id)).toEqual(password('c1'));

      // The same through a record without a hardware ID at the new address.
      const { id } = await registry.create({ name: 'Old', ipAddress: '10.0.3.3', ...probe() });
      await registry.updateProbe(id, probe({ hardwareId: MAC, authState: 'none' }));
      expect(await registry.findById(device.id)).toMatchObject({ ipAddress: '10.0.3.3' });
      expect(await registry.findAdminPassword(device.id)).toEqual(password('c1'));
    });

    it('takes nothing but the problem from the answer of another device', async () => {
      const { registry } = setup();
      const { device } = await registry.register(found('10.0.3.1', { authState: 'required' }));
      await registry.saveAdminPassword(device.id, password('c1'));
      const stranger = probe({ hardwareId: OTHER, generation: 1, model: 'SHSW-1', authState: 'none' });
      expect(await registry.updateProbe(device.id, stranger)).toBe(device.id);
      expect(await registry.findById(device.id)).toMatchObject({
        hardwareId: MAC,
        generation: 2,
        adminPasswordState: 'stored',
        lastProbeError: expect.stringContaining('Another Shelly'),
      });
      expect(await registry.updateProbe(999, stranger)).toBe(999);
    });

    it('tells listeners about every change until they stop listening', async () => {
      const { registry } = setup();
      const changed: number[] = [];
      const stop = registry.onChange((id) => changed.push(id));
      const { device } = await registry.register(found('10.0.3.1'));
      await registry.saveAdminPassword(device.id, password('c1'));
      await registry.markAdminPasswordRejected(device.id, 'c1');
      await registry.updateAuthState(device.id, 'none');
      await registry.delete(device.id);
      expect(changed).toEqual(Array(5).fill(device.id));
      stop();
      await registry.register(found('10.0.3.1'));
      expect(changed).toHaveLength(5);
    });
  });
});
