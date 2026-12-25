import { DynamicModule } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import type { DataSource } from 'typeorm';
import { closeTestDataSource, createTestDataSource } from './test-database';

/**
 * `TypeOrmModule.forRoot` for specs that boot Nest modules: every compiled module graph gets a private PostgreSQL
 * database built from the entities. `dropTestDatabases()` removes them again (call it in `afterAll`).
 */
const sources: Promise<DataSource>[] = [];

export const testTypeOrmModule = (): DynamicModule =>
  TypeOrmModule.forRootAsync({
    // One attempt: a retry would create another database, perhaps after `dropTestDatabases()`.
    useFactory: () => ({ type: 'postgres', retryAttempts: 1 }),
    // Registered before it is open: a module graph that fails to compile rejects while the database is still made.
    dataSourceFactory: () => {
      const opening = createTestDataSource({ synchronize: true });
      sources.push(opening);
      return opening;
    },
  });

export async function dropTestDatabases(): Promise<void> {
  const settled = await Promise.allSettled(sources.splice(0));
  await Promise.all(
    settled.map((result) => (result.status === 'fulfilled' ? closeTestDataSource(result.value) : undefined)),
  );
}
