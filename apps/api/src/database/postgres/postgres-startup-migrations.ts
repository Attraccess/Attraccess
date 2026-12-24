import { Logger } from '@nestjs/common';
import { Client } from 'pg';
import type { DataSource, DataSourceOptions } from 'typeorm';
import { useEphemeralMainSecret } from '../../main-secret/main-secret';
import { refuseRemovedVariables } from '../../main-secret/moved-variables';
import { checkMainSecret, prepareMainSecret } from '../../main-secret/startup-conversion';
import { inspectPendingSqlite } from '../sqlite/sqlite-precheck';
import { resolveDatabaseBackend } from '../backend/resolve-database-backend';
import { acquireAdvisoryLock, POSTGRES_MIGRATION_LOCK_KEY } from './postgres-advisory-lock';
import { parsePostgresConfig, redactDatabaseUrl, sslOption, type PostgresConfig } from './postgres-config';
import { waitForPostgres } from './postgres-connection';

const logger = new Logger('DatabaseStartup');

/** A connection of its own for the main secret steps, with the schema the API uses. */
async function withClient<T>(config: PostgresConfig, work: (client: Client) => Promise<T>): Promise<T> {
  const client = new Client({
    connectionString: config.url,
    ssl: sslOption(config.ssl),
    application_name: 'attraccess-startup',
    options: `-c search_path="${config.schema}"`,
  });
  client.on('error', () => undefined);
  await client.connect();
  try {
    return await work(client);
  } finally {
    await client.end().catch(() => undefined);
  }
}

async function runMigrations(): Promise<void> {
  const backend = resolveDatabaseBackend();
  const source: DataSource = backend.createDataSource({
    ...(backend.createDataSourceOptions() as DataSourceOptions),
    entities: [],
    migrationsRun: false,
  } as DataSourceOptions);
  try {
    await source.initialize();
    await source.runMigrations();
  } finally {
    if (source.isInitialized) await source.destroy().catch(() => undefined);
  }
}

/**
 * Runs before the application connection opens, before the license check, before any plugin starts and before HTTP or
 * devices are accepted: waits for PostgreSQL, applies the pending core migrations and moves an installation of an
 * earlier version to its main secret, all while holding the migration lock. Instances that start together take turns;
 * the later ones find nothing pending (TypeORM itself takes no lock). The migrations include the import of an existing
 * SQLite installation. Afterwards the start stops when variables that are no longer read are still set.
 *
 * SKIP_DATABASE_MIGRATIONS=true: another instance does all this, so only the main secret is checked; without a
 * DATABASE_URL (a build step that never uses a database) not even that.
 */
export async function migrateDatabaseAtStartup(): Promise<void> {
  if (process.env.SKIP_DATABASE_MIGRATIONS === 'true') {
    if (!process.env.DATABASE_URL?.trim()) return useEphemeralMainSecret();
    const config = parsePostgresConfig();
    await waitForPostgres(config);
    await withClient(config, (client) => checkMainSecret(client));
    return refuseRemovedVariables();
  }
  resolveDatabaseBackend();
  const config = parsePostgresConfig();
  logger.log(`Database: PostgreSQL ${redactDatabaseUrl(config.url)} (schema ${config.schema})`);
  await waitForPostgres(config);
  const lock = await acquireAdvisoryLock(config, POSTGRES_MIGRATION_LOCK_KEY, () =>
    logger.log('Waiting for another instance to finish the database migrations...'),
  );
  let closed: string | undefined;
  try {
    closed = await withClient(config, async (client) => {
      const prepared = await prepareMainSecret(client, inspectPendingSqlite);
      await runMigrations();
      return prepared.finish();
    });
  } finally {
    // A lock connection that dropped during a long import has released the lock already; its error must not hide the
    // migration's own.
    await lock.release().catch((error: Error) => logger.warn(`Releasing the migration lock failed: ${error.message}`));
  }
  refuseRemovedVariables(process.env, closed);
}
