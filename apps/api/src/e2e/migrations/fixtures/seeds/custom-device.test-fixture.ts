import type { DataSource } from 'typeorm';
import { CustomDevice, DeviceSplitNotice } from '@attraccess/database-entities';
import { CustomDeviceDefinitionSchema } from '@attraccess/application-models';
import { ensureEntity } from '../seed-storage.test-fixture';

export async function migrationCustomDeviceSeeds(dataSource: DataSource, seedTag: string) {
  await ensureEntity(dataSource.getRepository(CustomDevice), () => ({
    id: '00000000-0000-4000-8000-000000000001',
    kind: 'http' as const,
    name: `Seed device ${seedTag}`,
    definition: CustomDeviceDefinitionSchema.parse({}),
  }));
  await ensureEntity(dataSource.getRepository(DeviceSplitNotice), () => ({
    name: `Seed split ${seedTag}`,
    httpDeviceId: '00000000-0000-4000-8000-000000000001',
    mqttDeviceId: '00000000-0000-4000-8000-000000000002',
    otherMqttDeviceIds: [],
    unresolvedNodes: null,
  }));
}
