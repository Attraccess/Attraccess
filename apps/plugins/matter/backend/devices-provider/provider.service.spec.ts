// The Matter devices as Attraccess gets them: what a device offers, what needs attention, and when this instance can speak
// for the devices at all.
import { SidecarRequestError, SidecarUnavailableError } from '../client/errors';
import { bridge, CLUSTERS, doorLock, meterPlug } from '../testing/devices.test-utils';
import { createMatterHarness, endpoint, health, node, type MatterHarness } from '../testing/matter-harness.test-utils';

describe('the Matter devices', () => {
  let h: MatterHarness;

  beforeEach(() => {
    h = createMatterHarness();
    h.fake.nodes = [meterPlug(), bridge(), doorLock()];
  });
  afterEach(() => h.close());

  describe('what they offer', () => {
    it('is a part per endpoint, with the part that only speaks for the device set apart', async () => {
      const device = await h.provider.describe('20');
      expect(device).toMatchObject({ id: '20', name: 'Bridge', removable: true, attention: [] });
      expect(device?.parts.map(({ key, name, secondary }) => [key, name.en, secondary])).toEqual([
        ['0', 'Whole device (0)', true],
        ['3', 'Window (3)', undefined],
        ['4', expect.stringContaining('(4)'), undefined],
      ]);
    });

    it('is every value with its type, unit and choices, and whether the device can be asked', async () => {
      const states = (await h.provider.describe('12'))?.parts[1].states ?? [];
      const of = (key: string) => states.find((state) => state.key === key);
      expect(of('electricalPower.activePower')).toMatchObject({ type: 'number', unit: 'W', readable: true });
      expect(of('electricalEnergy.importedCumulative')).toMatchObject({ unit: 'kWh', cumulative: true });
      expect(of('onOff.on')).toMatchObject({ type: 'boolean', options: [{ value: 'true' }, { value: 'false' }] });
      expect(of('health.state')).toMatchObject({ type: 'enum', readable: false });
    });

    it('hides what only bounds another value', async () => {
      h.fake.nodes = [node('6', { endpoints: [endpoint(0, [0x28]), endpoint(1, [6, 8])] })];
      const states = (await h.provider.describe('6'))?.parts[1].states.map(({ key }) => key);
      expect(states).toContain('dimmable.level');
      expect(states?.filter((key) => /min|max/i.test(key))).toEqual([]);
    });

    it('is the five door lock events, filtered by what happened', async () => {
      const part = (await h.provider.describe('30'))?.parts[1];
      expect(part?.events.map(({ key, recoversMissed }) => [key, recoversMissed])).toEqual(
        ['alarm', 'doorStateChange', 'lockOperation', 'lockOperationError', 'lockUserChange'].map((event) => [
          `doorLock.${event}`,
          true,
        ]),
      );
      expect(part?.events[0].filters).toEqual([
        {
          key: 'alarm',
          name: expect.any(Object),
          type: 'choice',
          options: expect.arrayContaining([
            { value: 'lockJammed', name: { en: expect.any(String), de: expect.any(String) } },
          ]),
        },
      ]);
    });

    it('lets a device be removed from the fabric', async () => {
      expect(await h.provider.describe('30')).toMatchObject({ removable: true });
      await h.provider.remove('30');
      expect(await h.provider.describe('30')).toBeNull();
    });

    it('lets a device be renamed when it lets its name be written, and writes the name to its first part', async () => {
      const device = await h.provider.describe('30');
      expect(device?.renamable).toBe(h.fake.nodes.find((item) => item.nodeId === '30')?.labelWritable);
      const write = jest.spyOn(h.labels, 'write');
      await h.provider.rename('30', 'Basement hub');
      expect(write).toHaveBeenCalledWith('30', { endpointId: 0, label: 'Basement hub' }, null);
    });

    it('takes a name as the endpoint for names does: trimmed, and refused when it is too long for the device', async () => {
      const write = jest.spyOn(h.labels, 'write');
      // 17 umlauts are 34 bytes: more than a device keeps.
      await expect(h.provider.rename('30', 'ü'.repeat(17))).rejects.toMatchObject({ status: 400 });
      expect(write).not.toHaveBeenCalled();
      await expect(h.provider.rename('30', 'ü'.repeat(17))).rejects.toMatchObject({
        response: { text: { de: expect.stringContaining('höchstens 32 Bytes') } },
      });
      await h.provider.rename('30', '  Basement hub ');
      expect(write).toHaveBeenCalledWith('30', { endpointId: 0, label: 'Basement hub' }, null);
    });

    it('asks for the keys of the plugin endpoints that do the same', () => {
      expect(h.provider.permissions).toEqual({
        remove: ['matter.devices.commission'],
        rename: ['matter.devices.manage'],
        execute: ['matter.devices.command-direct'],
        read: ['matter.devices.read'],
      });
    });

    it('is every command the device takes, also while it cannot be reached', async () => {
      const part = endpoint(1, [6]);
      part.clusters = part.clusters.map((cluster) => ({ ...cluster, acceptedCommandIds: [0, 1] }));
      h.fake.nodes = [node('6', { endpoints: [endpoint(0, [0x28]), part] })];
      h.fake.health.set('6', health('6', { state: 'unreachable' }));
      const actions = (await h.provider.describe('6'))?.parts[1].actions;
      expect(actions?.map(({ key, confirms }) => [key, confirms])).toEqual([
        ['onOff.on', true],
        ['onOff.off', true],
      ]);
      // Longer than the command service itself takes to find out.
      expect(actions?.[0].timeoutSeconds).toBeGreaterThan(h.commands.settleBudgetMs() / 1000);
    });

    const withAggregator = () => {
      const [root, ...parts] = bridge().endpoints;
      const aggregator = endpoint(1, [], { deviceTypes: [{ deviceTypeId: 0x000e, revision: 1 }] });
      return { ...bridge(), endpoints: [root, aggregator, ...parts] };
    };

    it.each([
      [withAggregator(), 'bridge'],
      [doorLock(), 'lock'],
      [meterPlug(), 'plug'],
      [node('6', { endpoints: [endpoint(0, [0x28]), endpoint(1, [0x0402])] }), 'sensor'],
      [node('6', { endpoints: [endpoint(0, [0x28])] }), 'other'],
    ])('makes it a kind of device (%#)', async (device, type) => {
      h.fake.nodes = [device];
      expect((await h.provider.describe(device.nodeId))?.type).toBe(type);
    });
  });

  it('are described while their values cannot be read', async () => {
    h.fake.handlers['nodes.state.get'] = h.fake.handlers['nodes.state.list'] = () => {
      throw new SidecarUnavailableError('gone');
    };
    expect((await h.provider.describe('12'))?.parts).toHaveLength(2);
    expect((await h.provider.list()).map(({ id }) => id)).toEqual(['12', '20', '30']);
  });

  it('are none without a fabric, and not known while nobody can say', async () => {
    const fail = (error: Error) => () => {
      throw error;
    };
    h.fake.handlers['inventory.list'] = fail(new SidecarRequestError('None.', { code: 'fabric_absent' }));
    expect(await h.provider.list()).toEqual([]);
    h.fake.handlers['inventory.list'] = fail(new SidecarUnavailableError('gone'));
    await expect(h.provider.list()).rejects.toThrow();
    h.fake.handlers['inventory.get'] = fail(new SidecarUnavailableError('gone'));
    await expect(h.provider.describe('12')).rejects.toThrow();
    expect(await h.provider.describe('not-a-node')).toBeNull();
  });

  describe('what needs attention', () => {
    const battery = (warning: number) => {
      const power = { clusterId: 0x2f, role: 'server' as const, revision: 2, acceptedCommandIds: [] };
      const root = endpoint(0, [0x28]);
      root.clusters = [...root.clusters, { ...power, featureMap: 0b10, attributeIds: [0, 1, 2, 12, 14] }];
      h.fake.nodes = [node('6', { endpoints: [root, endpoint(1, [CLUSTERS.contact])] })];
      h.fake.attributes.set('6', [
        { endpointId: 0, clusterId: 0x2f, attributeId: 14, value: warning as never },
        { endpointId: 0, clusterId: 0x2f, attributeId: 12, value: 10 as never },
      ]);
    };

    it.each([
      [1, 'warning'],
      [2, 'danger'],
    ])('is a low battery (%i), as a %s', async (level, severity) => {
      battery(level);
      const attention = (await h.provider.describe('6'))?.attention ?? [];
      expect(attention.map((notice) => notice.severity)).toContain(severity);
      expect(attention[0]).toMatchObject({
        text: { en: expect.stringContaining('Battery'), de: expect.stringContaining('Batterie') },
        link: '/devices/matter/6',
      });
    });

    it('is nothing for a battery that is fine', async () => {
      battery(0);
      expect((await h.provider.describe('6'))?.attention).toEqual([]);
    });
  });

  describe('when this instance can speak for them', () => {
    const { calls } = { calls: () => h.devices.registration.setReady.mock.calls };

    it('follows the sidecar and the storage, with the reason in both languages', () => {
      expect(h.devices.register).toHaveBeenCalledWith(h.provider);
      expect(calls()).toEqual([[true]]);
      h.setStorage('owned_elsewhere');
      h.setStorage('attached');
      h.fake.setState('degraded');
      const reason = (en: string) => ({ en: expect.stringContaining(en), de: expect.any(String) });
      expect(calls().slice(1)).toEqual([
        [false, reason('Another Attraccess instance')],
        [true],
        [false, reason('not connected')],
      ]);
    });

    it('says when the devices changed, and leaves with the plugin', () => {
      h.bus.inventoryChanged();
      expect(h.devices.registration.changed).toHaveBeenCalledTimes(1);
      h.provider.onModuleDestroy();
      expect(h.devices.registration.unregister).toHaveBeenCalledTimes(1);
    });
  });
});
