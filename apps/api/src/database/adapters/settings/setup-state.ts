import { Setting } from '@attraccess/database-entities';
import { EntityManager } from 'typeorm';
import { INSTALLATION_KEYS, INSTALLATION_PARENT } from '../../../settings/constants';

const SETUP_COMPLETED = { parent: INSTALLATION_PARENT, key: INSTALLATION_KEYS.setupCompleted };

/** Reads the database, not the settings cache: another API node may have written the row a moment ago. */
export function isSetupCompleted(manager: EntityManager): Promise<boolean> {
  return manager.getRepository(Setting).existsBy(SETUP_COMPLETED);
}

/** Idempotent, also when several transactions write it at once. */
export async function recordSetupCompleted(manager: EntityManager): Promise<void> {
  await manager
    .createQueryBuilder()
    .insert()
    .into(Setting)
    .values({ ...SETUP_COMPLETED, value: 'true' })
    .orIgnore()
    .execute();
}
