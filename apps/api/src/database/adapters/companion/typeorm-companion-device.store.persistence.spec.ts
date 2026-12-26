import { CompanionDevice, Resource, ResourceFlowNode } from '@attraccess/database-entities';
import { ResourceFlowNodeType, ResourceType } from '@attraccess/application-models';
import { DataSource } from 'typeorm';
import { closeTestDataSource, createTestDataSource } from '../../../test-utils/test-database';
import { seedResourceFlow } from '../../../test-utils/resource-flow.test-fixture';
import { CompanionNameTakenError } from '../../../companion/companion-device.port';
import { TypeOrmCompanionDeviceStore } from './typeorm-companion-device.store';

describe('TypeOrmCompanionDeviceStore on real PostgreSQL', () => {
  let source: DataSource;
  let store: TypeOrmCompanionDeviceStore;

  beforeEach(async () => {
    source = await createTestDataSource();
    store = new TypeOrmCompanionDeviceStore(
      source.getRepository(CompanionDevice),
      source.getRepository(ResourceFlowNode),
    );
  });

  afterEach(() => closeTestDataSource(source));

  it('registers, finds, renames, locks and deletes a device with neutral records', async () => {
    const created = await store.registerDevice({ name: 'abcd', tokenHash: 'hash' });
    expect(created).toMatchObject({ name: 'abcd', tokenHash: 'hash', locked: false, appVersion: null, resources: [] });
    expect(created.autoLogoffSeconds).toBe(30);

    await store.recordConnection(created.id, '1.2.3');
    await store.setLocked(created.id, true);
    const found = await store.findDevice(created.id);
    expect(found).toMatchObject({ id: created.id, locked: true, appVersion: '1.2.3' });
    expect(found?.lastConnection).toBeInstanceOf(Date);

    expect(await store.updateDevice(created.id, { name: 'Desk PC' })).toMatchObject({
      name: 'Desk PC',
      autoLogoffSeconds: 30,
    });
    expect(await store.updateDevice(created.id, { autoLogoffSeconds: 90 })).toMatchObject({
      name: 'Desk PC',
      autoLogoffSeconds: 90,
    });
    expect(await store.updateDevice(created.id, {})).toMatchObject({ name: 'Desk PC', autoLogoffSeconds: 90 });
    expect(await store.listDevices()).toHaveLength(1);

    await store.deleteDevice(created.id);
    expect(await store.updateDevice(created.id, { name: 'Gone PC' })).toBeNull();
    expect(await store.findDevice(created.id)).toBeNull();
  });

  it('says that another PC has the name', async () => {
    await store.registerDevice({ name: 'Laser PC', tokenHash: 'hash' });
    const { id } = await store.registerDevice({ name: 'abcd', tokenHash: 'hash' });
    await expect(store.updateDevice(id, { name: 'Laser PC' })).rejects.toBeInstanceOf(CompanionNameTakenError);
    expect((await store.findDevice(id))?.name).toBe('abcd');
  });

  it('keeps the app version when a connection reports none', async () => {
    const device = await store.registerDevice({ name: 'abcd', tokenHash: 'hash' });
    await store.recordConnection(device.id, '1.0.0');
    await store.recordConnection(device.id);
    expect((await store.findDevice(device.id))?.appVersion).toBe('1.0.0');
  });

  it('finds the distinct resources whose flows control the PC', async () => {
    const resources = source.getRepository(Resource);
    const { id: resourceA } = await resources.save({ name: 'Printer', type: ResourceType.Machine });
    const { id: resourceB } = await resources.save({ name: 'Laser', type: ResourceType.Machine });
    const flows = new Map([
      [resourceA, await seedResourceFlow(source, resourceA, 1001)],
      [resourceB, await seedResourceFlow(source, resourceB, 1002)],
    ]);
    const control = ResourceFlowNodeType.OUTPUT_DEVICE_CONTROL;
    let counter = 0;
    const node = (resourceId: number, type: ResourceFlowNodeType, provider: string, deviceId: string) =>
      source.getRepository(ResourceFlowNode).save({
        id: `node-${counter++}`,
        resourceId,
        flowId: flows.get(resourceId),
        type,
        position: { x: 0, y: 0 },
        data: { provider, deviceId },
      });
    await node(resourceA, control, 'companion', '7');
    await node(resourceA, control, 'companion', '7');
    await node(resourceB, control, 'companion', '8');
    await node(resourceB, control, 'http', '7');
    await node(resourceB, ResourceFlowNodeType.INPUT_DEVICE_EVENT, 'companion', '7');

    expect(await store.findResourcesControlledBy(7)).toEqual([{ id: resourceA, name: 'Printer' }]);
    expect(await store.findResourcesControlledBy(99)).toEqual([]);
  });
});
