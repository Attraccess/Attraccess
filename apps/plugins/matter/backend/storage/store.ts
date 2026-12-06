// The sidecar's matter.js storage, in the plugin's table. Every value is encrypted with the host's secrets before it is
// written, and a commit is one database transaction: it is answered only once the database committed it.
import type { StorageChange, StorageOperation } from '@attraccess/matter-contract';
import type { PluginContext, PluginStorageWhere } from '@attraccess/plugins-backend-sdk';
import { matterStorage, type MatterStorageRow, type MatterTables } from '../plugin-storage/access';

const SEPARATOR = '.';

/** The context itself and everything below it; the empty context is everything. */
const subtree = (context: string): PluginStorageWhere<MatterStorageRow> =>
  context === '' ? {} : { or: [{ context }, { context: { startsWith: `${context}${SEPARATOR}` } }] };

export class MatterSidecarStore {
  constructor(private readonly context: PluginContext) {}

  private get storage() {
    return matterStorage(this.context);
  }

  /** Performs one request of the storage channel and returns its result. */
  async handle(request: StorageOperation): Promise<Record<string, unknown>> {
    const { tables } = this.storage;
    switch (request.op) {
      case 'get': {
        const context = request.context.join(SEPARATOR);
        const row = await tables.matterStorage.findOne({ where: { context, key: request.key } });
        return { value: row ? this.context.secrets.decrypt(row.value) : null };
      }
      case 'keys':
        return { keys: (await this.rowsOf(request.context)).map((row) => row.key) };
      case 'values': {
        const rows = await this.rowsOf(request.context);
        return {
          values: Object.fromEntries(rows.map((row) => [row.key, this.context.secrets.decrypt(row.value)])),
        };
      }
      case 'contexts':
        return { contexts: await this.contextsBelow(request.context) };
      case 'commit':
        await this.commit(request.changes);
        return {};
    }
  }

  private rowsOf(context: string[]) {
    return this.storage.tables.matterStorage.find({ where: { context: context.join(SEPARATOR) } });
  }

  private async contextsBelow(context: string[]): Promise<string[]> {
    const prefix = context.join(SEPARATOR);
    const rows = await this.storage.tables.matterStorage.find(
      prefix === '' ? {} : { where: { context: { startsWith: `${prefix}${SEPARATOR}` } } },
    );
    return [...new Set(rows.map((row) => row.context.split(SEPARATOR)[context.length]))];
  }

  private commit(changes: readonly StorageChange[]): Promise<void> {
    return this.storage.transaction(async (tables) => {
      for (const change of changes) await this.apply(tables, change);
    });
  }

  private async apply(tables: MatterTables, change: StorageChange): Promise<void> {
    const context = change.context.join(SEPARATOR);
    if (change.type === 'clear') {
      await tables.matterStorage.delete(subtree(context));
      return;
    }
    if (change.type === 'delete') {
      await tables.matterStorage.delete({ context, key: change.key });
      return;
    }
    for (const [key, value] of Object.entries(change.values)) {
      await tables.matterStorage.upsert(
        { context, key, value: this.context.secrets.encrypt(value) },
        { conflictOn: ['context', 'key'] },
      );
    }
  }
}
