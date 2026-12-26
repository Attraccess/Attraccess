import type { PluginStorageTablesApi } from '@attraccess/plugins-backend-sdk';
import type { zigbeeStorage } from '../storage';
import { EXPOSES, fakeDevice } from '../testing/devices.fixture';
import { FakeZ2m } from '../testing/fake-z2m.test-utils';
import { pause, until, Zigbee2MqttRig } from '../testing/rig.test-utils';

type Tables = PluginStorageTablesApi<typeof zigbeeStorage.tables>;

const PLUG = '0x00158d0001111111';
/** Longer than the plugin waits before it saves what it heard. */
const SAVED = 260;

describe('the connections and what is kept of them', () => {
  let rig: Zigbee2MqttRig;
  /** The tables as the running services use them. */
  const tables = () => Reflect.get(rig.bridges, 'tables') as Tables;
  beforeEach(async () => {
    rig = new Zigbee2MqttRig();
    rig.z2m.devices = [fakeDevice(PLUG, 'Saw plug', EXPOSES.plug)];
    await rig.start();
  });
  afterEach(() => rig.stop());

  const restartAlone = async () => {
    rig.broker.down.add(1);
    await rig.restart();
    return rig.connection.inventory;
  };

  it('keeps the last device list under the connection, for when nothing can be heard', async () => {
    await pause(SAVED);
    await expect(tables().inventories.find()).resolves.toEqual([
      expect.objectContaining({ bridgeId: rig.connection.config.id, version: 1, place: '1 zigbee2mqtt' }),
    ]);
    expect((await restartAlone())?.devices[0].name).toBe('Saw plug');
  });

  it.each([
    ['another version', { version: 2 }],
    ['another shape', { inventory: { info: null, devices: [{ name: 'x' }], groups: [] } }],
    ['another place', { place: '1 elsewhere' }],
  ])('takes a kept list of %s as not known', async (_, patch) => {
    await pause(SAVED);
    await tables().inventories.update({ bridgeId: rig.connection.config.id }, patch);
    await expect(restartAlone()).resolves.toBeNull();
    expect(() => rig.bridges.locate(PLUG)).toThrow('not listed');
  });

  it('writes what was just heard before the plugin stops', async () => {
    rig.z2m.devices[0].friendly_name = 'Table saw';
    rig.z2m.list();
    await until(() => rig.connection.inventory?.devices[0].name === 'Table saw');
    expect((await restartAlone())?.devices[0].name).toBe('Table saw');
  });

  it('forgets the list with the connection, whatever is still being written', async () => {
    const { id } = rig.connection.config;
    await pause(SAVED);
    const { upsert } = tables().inventories;
    let land = (): void => undefined;
    const writing = jest.spyOn(tables().inventories, 'upsert').mockImplementation(async (...args) => {
      await new Promise<void>((resolve) => (land = resolve));
      return upsert.apply(tables().inventories, args);
    });
    rig.z2m.devices[0].friendly_name = 'Table saw';
    rig.z2m.list();
    await until(() => writing.mock.calls.length === 1);
    // Another one waits behind it.
    rig.z2m.devices[0].friendly_name = 'Band saw';
    rig.z2m.list();
    await until(() => rig.connection.inventory?.devices[0].name === 'Band saw');
    const deleted = rig.bridges.delete(id);
    await pause(SAVED);
    land();
    await deleted;
    await pause(SAVED);
    expect(writing).toHaveBeenCalledTimes(1);
    await expect(tables().inventories.find()).resolves.toEqual([]);
  });

  it('starts anew when a connection moves, and keeps nothing of the former place', async () => {
    const { id } = rig.connection.config;
    // Heard just before, so not saved yet.
    rig.z2m.devices[0].friendly_name = 'Table saw';
    rig.z2m.list();
    await until(() => rig.connection.inventory?.devices[0].name === 'Table saw');
    const moved = await rig.bridges.update(id, { name: ' Barn ', mqttServerId: 2, baseTopic: 'barn/' });
    expect(moved.config).toEqual({ id, name: 'Barn', mqttServerId: 2, baseTopic: 'barn' });
    expect(moved.inventory).toBeNull();
    await pause(SAVED);
    await expect(tables().inventories.find()).resolves.toEqual([]);

    const barn = new FakeZ2m(rig.broker, 2, 'barn');
    barn.devices = [fakeDevice('0x00158d0002222222', 'Button', EXPOSES.button)];
    barn.online();
    await until(() => moved.inventory?.devices[0]?.name === 'Button');
    await pause(SAVED);
    await expect(tables().inventories.find()).resolves.toMatchObject([{ place: '2 barn' }]);
    barn.close();
  });

  it('keeps running, with its devices, when only its name changes', async () => {
    const { connection } = rig;
    const renamed = await rig.bridges.update(connection.config.id, {
      name: 'Workshop',
      mqttServerId: 1,
      baseTopic: 'zigbee2mqtt',
    });
    expect(renamed).toBe(connection);
    expect(renamed.config.name).toBe('Workshop');
    expect(renamed.inventory).not.toBeNull();
  });

  it('does not move to where another connection is', async () => {
    const other = await rig.bridges.create({ mqttServerId: 2, baseTopic: 'zigbee2mqtt' });
    const place = { mqttServerId: 1, baseTopic: 'zigbee2mqtt' };
    await expect(rig.bridges.update(other.config.id, place)).rejects.toMatchObject({ status: 409 });
  });

  it('follows a change that was stored while it was reading', async () => {
    const { find } = tables().bridges;
    let answer = (): void => undefined;
    jest.spyOn(tables().bridges, 'find').mockImplementationOnce(async (...args) => {
      const rows = await find.apply(tables().bridges, args);
      await new Promise<void>((resolve) => (answer = resolve));
      return rows;
    });
    const running = rig.bridges.sync();
    await pause(10);
    await tables().bridges.insert({ mqttServerId: 2, baseTopic: 'barn' });
    const asked = rig.bridges.sync();
    answer();
    await asked;
    expect(rig.bridges.all().map(({ config }) => config.baseTopic)).toEqual(['zigbee2mqtt', 'barn']);
    await running;
  });

  it('reads the kept lists only for connections that start', async () => {
    const read = jest.spyOn(tables().inventories, 'get');
    await rig.bridges.sync();
    await rig.provider.list();
    expect(read).not.toHaveBeenCalled();
    await rig.bridges.create({ mqttServerId: 2, baseTopic: 'barn' });
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('finds a device where it was heard last', async () => {
    const barn = new FakeZ2m(rig.broker, 2);
    barn.devices = [fakeDevice(PLUG, 'Barn plug', EXPOSES.plug)];
    barn.online();
    await rig.bridges.create({ mqttServerId: 2, baseTopic: 'zigbee2mqtt' });
    await until(() => rig.bridges.all()[1].online && rig.bridges.all()[1].inventory !== null);
    await pause(60);
    const name = () => rig.bridges.locate(PLUG)?.device?.name;
    expect(name()).toBe('Saw plug');
    barn.report('Barn plug', { state: 'ON' });
    await until(() => name() === 'Barn plug');
    // An outage does not take it back to where it was before.
    rig.broker.lose(2);
    expect(name()).toBe('Saw plug');
    rig.broker.restore(2);
    await until(() => rig.bridges.all()[1].online);
    expect(name()).toBe('Barn plug');
    await pause(10);
    rig.z2m.join(PLUG);
    await until(() => name() === 'Saw plug');
    barn.close();
  });

  it('knows what the MQTT servers are called, without asking at every look', async () => {
    expect(rig.bridges.serverName(1)).toBe('Server 1');
    const asked = jest.spyOn(rig.context, 'getMqttServerConfig');
    await rig.bridges.sync();
    expect(asked).not.toHaveBeenCalled();
    expect(rig.bridges.serverName(9)).toBeNull();
  });
});
