import type { DataSource } from 'typeorm';
import { CustomDevice } from '@attraccess/database-entities';
import { CustomDeviceDefinitionSchema } from '@attraccess/application-models';
import { ensureEntity } from '../seed-storage.test-fixture';

export async function migrationCustomDeviceSeeds(dataSource: DataSource, seedTag: string) {
  await ensureEntity(dataSource.getRepository(CustomDevice), () => ({
    id: '00000000-0000-4000-8000-000000000001',
    name: `Seed device ${seedTag}`,
    definition: CustomDeviceDefinitionSchema.parse({}),
  }));
}
