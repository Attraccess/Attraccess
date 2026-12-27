import type { DataSource } from 'typeorm';

const HTTP_DEFINITION = { connections: [], states: [], actions: [] };
const MQTT_DEFINITION = {
  discoveryId: null,
  serverId: 1,
  availability: null,
  states: [],
  events: [],
  actions: [],
};

/**
 * One HTTP and one MQTT device, written as the tables of the two kinds hold them, a picture of each table, and what is
 * remembered and chosen for a device after an interruption.
 */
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
  await dataSource.query(
    `INSERT INTO "device_picture" ("provider", "kind", "key", "status", "filename", "version")
     VALUES ('mqtt', 'logo', $1, 'ok', 'seed.webp', '') ON CONFLICT DO NOTHING`,
    [`seed-${seedTag}`],
  );
  await dataSource.query(
    `INSERT INTO "device_picture_upload" ("provider", "deviceId", "filename")
     VALUES ('mqtt', $1, 'seed.webp') ON CONFLICT DO NOTHING`,
    [`seed-${seedTag}`],
  );
  await dataSource.query(
    `INSERT INTO "device_desired_state" ("provider", "deviceId", "part", "action", "arguments", "effects")
     VALUES ('mqtt', $1, '', 'on', '{}', '[{"state":"power","value":true}]')`,
    [`seed-${seedTag}`],
  );
  await dataSource.query(
    `INSERT INTO "device_interruption" ("provider", "deviceId", "mode")
     VALUES ('mqtt', $1, 'off') ON CONFLICT DO NOTHING`,
    [`seed-${seedTag}`],
  );
}
