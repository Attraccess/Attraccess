import { HTTP_DEVICE_PROVIDER, ResourceFlowNodeType } from '@attraccess/application-models';
import { deviceReading, type DeviceProvider } from '@attraccess/plugins-backend-sdk';
import { NotFoundException } from '@nestjs/common';
import { DeviceWatchService } from '../device-watch.service';
import { DeviceProviderRegistry } from '../provider-registry.service';
import { testPictures } from '../pictures/device-picture.test-fixture';
import { FakeDeviceProvider, plugDescription } from '../testing/fake-device-provider.test-fixture';
import { DeviceDirectoryController } from './device-directory.controller';
import { DeviceDirectoryService } from './device-directory.service';
import type { DeviceFlowLookup, SavedDeviceNode } from './device-flow-lookup.port';
import { DeviceLookupService, PROVIDER_LIMIT_MS } from './device-lookup.service';
import { DevicePresenterService } from './device-presenter.service';
import { DeviceViewService } from './device-view.service';
import { ResourceDevicesController } from './resource-devices.controller';
import { ResourceDevicesService } from './resource-devices.service';

const {
  INPUT_DEVICE_HEALTH_CHANGED: health,
  PROCESSING_DEVICE_READ_STATE: read,
  OUTPUT_DEVICE_CONTROL: control,
} = ResourceFlowNodeType;

describe('the device directory', () => {
  let registry: DeviceProviderRegistry;
  let watch: DeviceWatchService;
  let view: DeviceViewService;
  let provider: FakeDeviceProvider;
  let nodes: SavedDeviceNode[];
  let directory: DeviceDirectoryController;
  let tile: ResourceDevicesController;
  let pictures: ReturnType<typeof testPictures>;

  const laser = {
    id: 1,
    name: 'Main flow',
    enabled: true,
    stopped: false,
    scope: 'resource',
    resourceId: 1,
    resourceName: 'Laser',
  } as const;
  const off = { ...laser, id: 2, name: 'Switched off', enabled: false } as const;
  const global = {
    id: 3,
    name: 'Everywhere',
    enabled: true,
    stopped: false,
    scope: 'global',
    resourceId: null,
    resourceName: null,
  } as const;
  const add = (id: string, type: string, data: object, flow: SavedDeviceNode['flow'] = laser) =>
    nodes.push({ id, type, flow, data: { provider: 'fake', deviceId: 'plug', ...data } });

  beforeEach(() => {
    registry = new DeviceProviderRegistry();
    watch = new DeviceWatchService(registry);
    view = new DeviceViewService(watch);
    provider = new FakeDeviceProvider();
    registry.register('fake', provider).setReady(true);
    nodes = [];
    const flows: DeviceFlowLookup = {
      findDeviceNodes: async ({ provider: key, deviceId, resourceId }) =>
        nodes.filter(
          ({ data, flow }) =>
            (key === undefined || data.provider === key) &&
            (deviceId === undefined || data.deviceId === deviceId) &&
            (resourceId === undefined || flow.resourceId === resourceId),
        ),
    };
    const lookup = new DeviceLookupService(registry);
    pictures = testPictures(registry);
    const presenter = new DevicePresenterService(lookup, watch, view, pictures.service);
    // Deleting and renaming are not tried here: device-management.service.spec.ts does.
    directory = new DeviceDirectoryController(new DeviceDirectoryService(lookup, view, presenter, flows), {} as never);
    tile = new ResourceDevicesController(new ResourceDevicesService(lookup, view, presenter, flows));
  });

  afterEach(() => {
    view.onModuleDestroy();
    watch.onModuleDestroy();
    jest.useRealTimers();
  });

  const hanging = (): DeviceProvider =>
    Object.assign(new FakeDeviceProvider(), {
      name: 'Hanging',
      list: () => new Promise<never>(() => undefined),
      describe: () => new Promise<never>(() => undefined),
    });

  it('gives every device its own picture, also one that is gone', async () => {
    registry.register(
      'shop',
      new FakeDeviceProvider(
        { ...plugDescription('saw'), name: 'Saw', picture: { product: 'saw' } },
        { ...plugDescription('drill'), name: 'Drill', picture: { product: 'drill' } },
      ),
    );
    add('gone', health, { provider: 'shop', deviceId: 'gone' });
    add('saw', health, { provider: 'shop', deviceId: 'saw' });
    add('drill', health, { provider: 'shop', deviceId: 'drill' });
    const device = (deviceId: string) => ({ provider: 'shop', deviceId });
    await pictures.store.saveUpload({ ...device('gone'), filename: 'gone.webp' });
    await pictures.store.saveUpload({ ...device('drill'), filename: 'drill.webp' });
    const shown = ({ id, picture }: { id: string; picture: { product: string | null; images: { url: string }[] } }) => [
      id,
      picture.product,
      ...picture.images.map(({ url }) => url),
    ];
    const expected = [
      ['drill', 'drill', '/cdn/device-pictures/uploads/drill.webp'],
      ['gone', null, '/cdn/device-pictures/uploads/gone.webp'],
      ['saw', 'saw'],
    ];
    const { devices } = await directory.getAll();
    expect(
      devices
        .filter(({ provider: key }) => key === 'shop')
        .map(shown)
        .sort(),
    ).toEqual(expected);
    expect((await tile.getAll(1)).devices.map(shown).sort()).toEqual(expected);
    expect(shown(await directory.getOne('shop', 'drill'))).toEqual(expected[0]);
  });

  describe('all devices', () => {
    it('gives the kind of a device in both languages', async () => {
      const kind = { en: 'Socket', de: 'Steckdose' };
      provider.devices.set('plug', { ...plugDescription(), kind });
      expect((await directory.getAll()).devices).toMatchObject([{ id: 'plug', kind }]);
    });

    it('gives every device with its values and the flows that use it, each flow once', async () => {
      provider.set('power', 42);
      add('read', read, { part: 'main', state: 'power' });
      add('lock', control, { parts: ['main'], action: 'on' });
      add('all', health, {}, global);
      const { providers, devices } = await directory.getAll();
      expect(providers).toEqual([{ key: 'fake', name: 'Fake', ready: true, status: 'ready', reason: null }]);
      expect(devices).toHaveLength(1);
      expect(devices[0]).toMatchObject({
        provider: 'fake',
        providerName: 'Fake',
        id: 'plug',
        name: 'Laser plug',
        removable: false,
        renamable: false,
        health: { state: 'reachable' },
        attention: [],
        missing: null,
      });
      expect(devices[0].flows).toEqual([laser, global]);
      expect(devices[0].values.map(({ state }) => state)).toEqual(['on', 'power', 'energy', 'alarm', 'mode']);
      expect(devices[0].values[1]).toEqual({
        part: 'main',
        partName: { en: 'Socket', de: 'Socket' },
        state: 'power',
        name: { en: 'Power', de: 'Power' },
        type: 'number',
        unit: 'W',
        options: [],
        reading: expect.objectContaining({ available: true, value: 42, unit: 'W' }),
      });
      expect(devices[0].values[2].reading).toMatchObject({ available: false, reason: 'not_reported', unit: 'kWh' });
    });

    it.each(['health', 'parts', 'name'] as const)(
      'shows the devices of the others when a plugin leaves out the %s of one',
      async (field) => {
        const wrong = { ...plugDescription('wrong'), [field]: undefined } as never;
        registry.register('broken', new FakeDeviceProvider(wrong)).setReady(true);
        add('broken', health, { provider: 'broken', deviceId: 'wrong' });
        const { providers, devices } = await directory.getAll();
        expect(providers).toMatchObject([
          { key: 'fake', status: 'ready' },
          { key: 'broken', ready: false, status: 'not_answering' },
        ]);
        expect(devices).toMatchObject([
          { provider: 'fake', id: 'plug', missing: null },
          { provider: 'broken', id: 'wrong', missing: 'provider_unavailable' },
        ]);
        await expect(directory.getOne('broken', 'wrong')).resolves.toMatchObject({ missing: 'provider_unavailable' });
      },
    );

    it('ignores a type and a model that a plugin built for an older SDK still sends', async () => {
      provider.devices.set('plug', { ...plugDescription(), type: 'lock', model: 'Acme 1' } as never);

      const [device] = (await directory.getAll()).devices;

      expect(device).toMatchObject({ provider: 'fake', id: 'plug', name: 'Laser plug', missing: null });
      expect(device).not.toHaveProperty('type');
      expect(device).not.toHaveProperty('model');
    });

    it('shows what a device does before what only concerns it as a whole', async () => {
      const description = plugDescription();
      const [main] = description.parts;
      const parts = [{ ...main, key: 'root', secondary: true }, main];
      provider.devices.set('plug', { ...description, parts });

      const [device] = (await directory.getAll()).devices;

      expect([...new Set(device.values.map(({ part }) => part))]).toEqual([main.key, 'root']);
      expect((await directory.getOne('fake', 'plug')).parts.map(({ key }) => key)).toEqual([main.key, 'root']);
    });

    it('says which provider cannot answer, and keeps the devices of the others', async () => {
      jest.useFakeTimers();
      registry.register('hanging', hanging());
      const broken = new FakeDeviceProvider();
      broken.connected = false;
      registry.register('broken', broken).setReady(false, { en: 'No sidecar.', de: 'Kein Sidecar.' });
      add('a', health, { provider: 'gone', deviceId: '1' });
      add('b', health, { provider: 'broken', deviceId: '2' });
      add('c', health, { deviceId: 'removed' });
      const answer = directory.getAll();
      await jest.advanceTimersByTimeAsync(PROVIDER_LIMIT_MS);
      // The plug did not report all of its values, which get a moment.
      await jest.advanceTimersByTimeAsync(500);
      const { providers, devices } = await answer;
      expect(providers).toMatchObject([
        { key: 'fake', status: 'ready' },
        { key: 'hanging', name: 'Hanging', ready: false, status: 'not_answering', reason: { en: expect.any(String) } },
        { key: 'broken', status: 'not_answering', reason: { en: 'No sidecar.' } },
        { key: 'gone', name: 'gone', ready: false, status: 'missing', reason: { de: expect.any(String) } },
      ]);
      expect(devices.map(({ provider: key, id, missing }) => [key, id, missing])).toEqual([
        ['fake', 'plug', null],
        ['gone', '1', 'provider_missing'],
        ['broken', '2', 'provider_unavailable'],
        ['fake', 'removed', 'device_missing'],
      ]);
      expect(devices[1]).toMatchObject({ name: '1', health: { state: 'unknown' }, flows: [laser] });
    });

    it('lists the devices of a provider that is not ready', async () => {
      registry.register(HTTP_DEVICE_PROVIDER, new FakeDeviceProvider());
      const { providers, devices } = await directory.getAll();
      expect(providers[1]).toMatchObject({ ready: false, status: 'not_ready' });
      expect(devices[1]).toMatchObject({ provider: 'http' });
      expect(devices[1]).not.toHaveProperty('custom');
    });

    it('takes the health from the observation when the provider knows it only then', async () => {
      const description = plugDescription();
      const unknown = { state: 'unknown', reason: null, since: null } as const;
      jest.spyOn(provider, 'list').mockResolvedValue([{ ...description, health: unknown }]);
      expect((await directory.getAll()).devices[0].health.state).toBe('reachable');
      provider.disconnect();
      expect((await directory.getAll()).devices[0].health.state).toBe('unknown');
    });
  });

  describe('one device', () => {
    it('gives its parts with values, events and actions, and the nodes that use it', async () => {
      provider.set('on', true);
      add('lock', control, { parts: ['main'], action: 'on', label: 'plug' }, off);
      const device = await directory.getOne('fake', 'plug');
      expect(device).toMatchObject({ id: 'plug', missing: null });
      expect(device.parts[0].states[0]).toMatchObject({ key: 'on', reading: { available: true, value: true } });
      expect(device.parts[0].actions.map(({ key }) => key)).toEqual(['on', 'toggle', 'publish', 'dim']);
      expect(device.parts[1].events[0]).toMatchObject({ key: 'pressed', recoversMissed: true });
      expect(device.flows).toEqual([
        {
          ...off,
          nodes: [
            { id: 'lock', type: control, label: 'plug', parts: ['main'], state: null, event: null, action: 'on' },
          ],
        },
      ]);
    });

    it('says what a flow uses and nobody has, and does not know anything else', async () => {
      add('a', health, { deviceId: 'removed' });
      await expect(directory.getOne('fake', 'removed')).resolves.toMatchObject({
        missing: 'device_missing',
        parts: [],
        flows: [{ id: 1 }],
      });
      await expect(directory.getOne('fake', 'nothing')).rejects.toThrow(NotFoundException);
      await expect(directory.getOne('nobody', '1')).rejects.toThrow(NotFoundException);
      provider.connected = false;
      await expect(directory.getOne('fake', 'nothing')).resolves.toMatchObject({ missing: 'provider_unavailable' });
    });

    it('leaves a replaced device out of the list while its replacement is there', async () => {
      const successor = new FakeDeviceProvider({ ...plugDescription('successor'), name: 'Successor' });
      const registration = registry.register('other', successor);
      registration.setReady(true);
      provider.devices.set('plug', { ...plugDescription(), replacedBy: { provider: 'other', deviceId: 'successor' } });
      const listed = async () => (await directory.getAll()).devices.map(({ id }) => id).sort();
      await expect(listed()).resolves.toEqual(['successor']);
      // Its own page still opens, and it comes back when nothing stands for it any more.
      await expect(directory.getOne('fake', 'plug')).resolves.toMatchObject({ id: 'plug', missing: null });
      registration.unregister();
      await expect(listed()).resolves.toEqual(['plug']);
    });

    it('warns about flows left on a replaced device, with a link only away from its own page', async () => {
      provider.devices.set('plug', { ...plugDescription(), replacedBy: { provider: 'fake', deviceId: 'successor' } });
      provider.devices.set('successor', plugDescription('successor'));
      add('lock', control, { parts: ['main'], action: 'on' });
      const onItsPage = (await directory.getOne('fake', 'plug')).attention;
      expect(onItsPage).toEqual([expect.objectContaining({ key: 'replaced' })]);
      expect(onItsPage[0]).not.toHaveProperty('link');
      const [onTile] = (await tile.getAll(1)).devices;
      expect(onTile.attention).toEqual([expect.objectContaining({ link: '/devices/fake/plug' })]);
    });

    it('gives the flows that use one part or state of it', async () => {
      add('power', read, { part: 'main', state: 'power' });
      add('on', read, { part: 'main', state: 'on' }, off);
      add('input', control, { parts: ['input:0'], action: 'on' }, global);
      const ids = async (query: object) =>
        (await directory.getFlows('fake', 'plug', query)).flows.map(({ id, nodes: used }) => [
          id,
          used.map((node) => node.id),
        ]);
      expect(await ids({})).toEqual([
        [1, ['power']],
        [2, ['on']],
        [3, ['input']],
      ]);
      expect(await ids({ part: 'main', state: 'on' })).toEqual([[2, ['on']]]);
      expect(await ids({ action: 'on' })).toEqual([[3, ['input']]]);
    });
  });

  describe('the devices of a resource', () => {
    it('gives the devices of its own flows with the values their nodes use', async () => {
      provider.set('power', 42);
      add('power', read, { part: 'main', state: 'power' });
      add('again', read, { part: 'main', state: 'power' }, off);
      add('lock', control, { parts: ['main'], action: 'on' });
      add('elsewhere', read, { deviceId: 'other', part: 'main', state: 'power' }, global);
      const { devices } = await tile.getAll(1);
      expect(devices).toHaveLength(1);
      expect(devices[0]).toMatchObject({ id: 'plug', missing: null, values: [{ state: 'power' }] });
      expect(devices[0].values[0].reading).toEqual(deviceReading(42, { unit: 'W', observedAt: expect.any(String) }));
      expect(devices[0].nodes[1]).toEqual({
        flowId: 2,
        flowName: 'Switched off',
        flowEnabled: false,
        nodeId: 'again',
        type: read,
        label: 'device',
        parts: ['main'],
        state: 'power',
        event: null,
        action: null,
        missing: null,
      });
      expect(provider.focus.get('plug')).toEqual([{ part: 'main', state: 'power' }]);
    });

    it('says what is missing, per node and for the device', async () => {
      add('fine', read, { part: 'main', state: 'power' });
      add('state', read, { part: 'main', state: 'gone' });
      add('device', read, { deviceId: 'removed', part: 'main', state: 'power' });
      add('provider', health, { provider: 'gone' });
      const { devices } = await tile.getAll(1);
      expect(devices.map(({ id, provider: key, missing }) => [key, id, missing])).toEqual([
        ['fake', 'plug', 'state_missing'],
        ['fake', 'removed', 'device_missing'],
        ['gone', 'plug', 'provider_missing'],
      ]);
      expect(devices[0].nodes.map(({ missing }) => missing)).toEqual([null, 'state_missing']);
      expect(devices[1].values).toEqual([]);
    });

    it('leaves out what only a stopped flow uses, which the device itself still names', async () => {
      add('a', 'output.device.control', { parts: ['main'], action: 'on' }, { ...laser, stopped: true });
      expect((await tile.getAll(1)).devices).toEqual([]);
      const { flows } = await directory.getFlows('fake', 'plug', { action: 'on' });
      expect(flows).toMatchObject([{ id: laser.id, stopped: true }]);
    });

    it('is empty without device nodes', async () => {
      await expect(tile.getAll(1)).resolves.toEqual({ devices: [] });
    });
  });
});
