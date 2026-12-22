import {
  definePluginStorage,
  f,
  step,
  table,
  type PluginContext,
  type PluginStorageRow,
  type PluginStorageTablesApi,
} from '@attraccess/plugins-backend-sdk';

/**
 * What the plugin knows about one MQTT server besides its connection: the port of the RabbitMQ management API
 * (ATT-1695, it used to be a column of the core's MQTT server). The id is the core's: a plain integer, no reference.
 *
 * A row stays behind when its MQTT server is deleted: the host emits no event for that, so nothing removes it. It is
 * harmless: rows are only ever looked up by the id of an existing server, and the core's serial ids are never reused,
 * so no later server picks up an orphan's port.
 */
export const serverSettingsTable = table(
  {
    id: f.id(),
    mqttServerId: f.integer(),
    /** 1-65535; null uses 15672, or 15671 with TLS. */
    managementPort: f.integer().optional(),
  },
  { indexes: [{ fields: ['mqttServerId'], unique: true }] },
);

export type ServerSettingsRow = PluginStorageRow<typeof serverSettingsTable>;

const tables = { serverSettings: serverSettingsTable };

export const rabbitmqStorage = definePluginStorage({
  tables,
  migrations: [
    {
      version: 1,
      name: 'baseline',
      steps: Object.entries(tables).map(([name, definition]) => step.createTable(name, definition)),
    },
  ],
});

export type RabbitmqTables = PluginStorageTablesApi<typeof rabbitmqStorage.tables>;

const opened = new WeakMap<PluginContext, RabbitmqTables>();

/** The plugin's tables, opened on first use (providers are built before the host serves the storage). */
export function tablesOf(context: Pick<PluginContext, 'storage'>): RabbitmqTables {
  let existing = opened.get(context as PluginContext);
  if (!existing) {
    existing = context.storage.open(rabbitmqStorage);
    opened.set(context as PluginContext, existing);
  }
  return existing;
}
