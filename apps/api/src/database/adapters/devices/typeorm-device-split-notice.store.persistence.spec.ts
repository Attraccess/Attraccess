import { DeviceSplitNotice } from '@attraccess/database-entities';
import { randomUUID } from 'node:crypto';
import type { DataSource } from 'typeorm';
import { DeviceSplitNoticeController } from '../../../devices/split-notice/device-split-notice.controller';
import { closeTestDataSource, createTestDataSource } from '../../../test-utils/test-database';
import { TypeOrmDeviceSplitNoticeStore } from './typeorm-device-split-notice.store';

describe('TypeOrmDeviceSplitNoticeStore on real PostgreSQL', () => {
  let source: DataSource;
  let store: TypeOrmDeviceSplitNoticeStore;

  beforeEach(async () => {
    source = await createTestDataSource();
    store = new TypeOrmDeviceSplitNoticeStore(source.getRepository(DeviceSplitNotice));
  });

  afterEach(() => closeTestDataSource(source));

  const add = (name: string, more: Partial<DeviceSplitNotice> = {}) =>
    source.getRepository(DeviceSplitNotice).save({
      name,
      httpDeviceId: randomUUID(),
      mqttDeviceId: randomUUID(),
      otherMqttDeviceIds: [],
      unresolvedNodes: null,
      ...more,
    });

  it('lists what was split, oldest first, and forgets it when it is dismissed', async () => {
    const [first, second] = [await add('Machine', { unresolvedNodes: 2 }), await add('Tie', { httpDeviceId: null })];
    expect(await store.list()).toEqual([
      {
        name: 'Machine',
        httpDeviceId: first.httpDeviceId,
        mqttDeviceId: first.mqttDeviceId,
        otherMqttDeviceIds: [],
        unresolvedNodes: 2,
      },
      {
        name: 'Tie',
        httpDeviceId: null,
        mqttDeviceId: second.mqttDeviceId,
        otherMqttDeviceIds: [],
        unresolvedNodes: null,
      },
    ]);
    await store.clear();
    expect(await store.list()).toEqual([]);
    await expect(store.clear()).resolves.toBeUndefined();
  });

  it('is what the endpoint answers and dismisses', async () => {
    const controller = new DeviceSplitNoticeController(store);
    await expect(controller.get()).resolves.toEqual({ splits: [] });
    const { httpDeviceId, mqttDeviceId } = await add('Machine', { unresolvedNodes: 3 });
    await add('Tie');
    const { splits } = await controller.get();
    expect(splits[0]).toEqual({
      name: 'Machine',
      httpDeviceId,
      mqttDeviceId,
      otherMqttDeviceIds: [],
      unresolvedNodes: 3,
    });
    // Nothing to resolve: the field is left out.
    expect(splits[1]).not.toHaveProperty('unresolvedNodes');
    await controller.clear();
    await expect(controller.get()).resolves.toEqual({ splits: [] });
  });
});
