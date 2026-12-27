import {
  CompanionDevice,
  Resource,
  ResourceFlowNode,
  ResourceUsageLifecycleAttempt,
} from '@attraccess/database-entities';
import { ResourceFlowNodeType, ResourceType } from '@attraccess/application-models';
import { DataSource } from 'typeorm';
import { closeTestDataSource, createTestDataSource } from '../../../test-utils/test-database';
import { seedResourceFlow } from '../../../test-utils/resource-flow.test-fixture';
import { CompanionNameTakenError, SessionChangeOverError } from '../../../companion/companion-device.port';
import { applyLocks } from './session-change-locks';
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

  describe('of an iPad', () => {
    const startChange = (id: string) =>
      source.getRepository(ResourceUsageLifecycleAttempt).insert({
        id,
        resourceId: 1,
        kind: 'end',
        transitionTime: new Date(),
        formSubmissions: [],
        billingItems: [],
      });
    const lockedOf = async (id: number) => (await store.findDevice(id))?.locked;

    it('stores what it says about itself', async () => {
      const { id } = await store.registerDevice({ name: 'iPad', tokenHash: 'hash', platform: 'ipados' });
      expect(await store.findDevice(id)).toMatchObject({ platform: 'ipados', canLock: null });
      await store.recordConnection(id, '1.0.0', { canLock: true });
      expect(await store.findDevice(id)).toMatchObject({ platform: 'ipados', canLock: true, appVersion: '1.0.0' });
      await store.setCanLock(id, false);
      expect((await store.listDevices())[0]).toMatchObject({ platform: 'ipados', canLock: false });
    });

    it('takes the state of a session change only while it runs, and the newest one of several', async () => {
      await source.getRepository(Resource).save({ name: 'Laser', type: ResourceType.Machine });
      const { id } = await store.registerDevice({ name: 'iPad', tokenHash: 'hash', platform: 'ipados' });
      const other = (await store.registerDevice({ name: 'Other', tokenHash: 'hash', platform: 'ipados' })).id;
      await startChange('b');
      await startChange('a');
      await store.setLocked(id, true, 'b');
      expect([await lockedOf(id), await lockedOf(other)]).toEqual([true, false]);
      await Promise.all([store.setLocked(id, false, 'a'), store.setLocked(other, true, 'a')]);
      expect([await lockedOf(id), await lockedOf(other)]).toEqual([false, true]);
      await source.getRepository(ResourceUsageLifecycleAttempt).delete('a');
      expect([await lockedOf(id), await lockedOf(other)]).toEqual([true, false]);
      await expect(store.setLocked(id, true, 'a')).rejects.toBeInstanceOf(SessionChangeOverError);
    });

    it('is not changed any more by a session change that asked earlier and takes place later', async () => {
      await source.getRepository(Resource).save({ name: 'Laser', type: ResourceType.Machine });
      const { id } = await store.registerDevice({ name: 'iPad', tokenHash: 'hash', platform: 'ipados' });
      await startChange('stop');
      await startChange('start');
      await store.setLocked(id, true, 'stop');
      await store.setLocked(id, false, 'start');
      await applyLocks(source.manager, 'start');
      await source.getRepository(ResourceUsageLifecycleAttempt).delete('start');
      expect(await lockedOf(id)).toBe(false);
      await applyLocks(source.manager, 'stop');
      await source.getRepository(ResourceUsageLifecycleAttempt).delete('stop');
      expect(await lockedOf(id)).toBe(false);
      await startChange('next');
      await store.setLocked(id, true, 'next');
      await applyLocks(source.manager, 'next');
      expect(await lockedOf(id)).toBe(true);
    });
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
