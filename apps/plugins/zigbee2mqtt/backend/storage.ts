// What the plugin keeps: the connections, the last known inventory of each, and its settings.
import { definePluginStorage, f, step, table, type PluginStorageRow } from '@attraccess/plugins-backend-sdk';

const bridges = table(
  {
    id: f.id(),
    name: f.string().optional(),
    mqttServerId: f.integer(),
    baseTopic: f.string(),
    /**
     * `StoredInventory`: what Zigbee2MQTT last listed, so its devices are described while it cannot be heard. Holds no
     * values of devices.
     */
    inventory: f.json().optional(),
  },
  { indexes: [{ fields: ['mqttServerId', 'baseTopic'], unique: true }] },
);

const settings = table({ key: f.string(), value: f.json() }, { primaryKey: ['key'] });

export const zigbeeStorage = definePluginStorage({
  tables: { bridges, settings },
  migrations: [
    {
      version: 1,
      name: 'baseline',
      steps: [step.createTable('bridges', bridges), step.createTable('settings', settings)],
    },
  ],
});

export type BridgeRow = PluginStorageRow<typeof bridges>;
