// What the plugin keeps: the connections, the last known inventory of each, and its settings.
import { definePluginStorage, f, step, table, type PluginStorageRow } from '@attraccess/plugins-backend-sdk';

const bridges = table(
  { id: f.id(), name: f.string().optional(), mqttServerId: f.integer(), baseTopic: f.string() },
  { indexes: [{ fields: ['mqttServerId', 'baseTopic'], unique: true }] },
);

/** See `bridge/inventory-store.ts`, the only reader and writer. */
const inventories = table(
  {
    bridgeId: f.integer(),
    /** The version of the shape below. */
    version: f.integer(),
    /** Where it was heard: a connection that was moved since does not have these devices. */
    place: f.string(),
    inventory: f.json(),
  },
  { primaryKey: ['bridgeId'] },
);

const settings = table({ key: f.string(), value: f.json() }, { primaryKey: ['key'] });

export const zigbeeStorage = definePluginStorage({
  tables: { bridges, inventories, settings },
  migrations: [
    {
      version: 1,
      name: 'baseline',
      steps: [
        step.createTable('bridges', bridges),
        step.createTable('inventories', inventories),
        step.createTable('settings', settings),
      ],
    },
  ],
});

export type BridgeRow = PluginStorageRow<typeof bridges>;
