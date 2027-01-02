import type { DataSource } from 'typeorm';
import { EntityManagerResolver } from '../entity-manager-resolver';
import { unitOfWorkFor } from '../shared-unit-of-work';
import { TypeOrmDesiredStateStore } from './typeorm-desired-state.store';

export function desiredStateStoreFor(source: DataSource): TypeOrmDesiredStateStore {
  const unitOfWork = unitOfWorkFor(source);
  return new TypeOrmDesiredStateStore(new EntityManagerResolver(unitOfWork, source), unitOfWork);
}
