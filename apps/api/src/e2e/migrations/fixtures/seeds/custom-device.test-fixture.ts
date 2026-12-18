import type { DataSource } from 'typeorm';

const HTTP_DEFINITION = { type: 'other', model: null, connections: [], states: [], actions: [] };
const MQTT_DEFINITION = {
  type: 'other',
  model: null,
  discoveryId: null,
  serverId: 1,
  availability: null,
  states: [],
  events: [],
  actions: [],
};

/** One HTTP and one MQTT device, written as the tables of the two kinds hold them. */
export async function migrationCustomDeviceSeeds(dataSource: DataSource, seedTag: string) {
  const seeds = [
    ['http_device', '00000000-0000-4000-8000-000000000001', `Seed HTTP device ${seedTag}`, HTTP_DEFINITION],
    ['mqtt_device', '00000000-0000-4000-8000-000000000002', `Seed MQTT device ${seedTag}`, MQTT_DEFINITION],
  ] as const;
  for (const [table, id, name, definition] of seeds) {
    await dataSource.query(
      `INSERT INTO "${table}" ("id", "name", "definition") SELECT $1, $2, $3 WHERE NOT EXISTS (SELECT 1 FROM "${table}")`,
      [id, name, JSON.stringify(definition)],
    );
  }
}
