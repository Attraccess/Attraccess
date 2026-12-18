import type { MigrationInterface, QueryRunner } from 'typeorm';
import { reshape, type DeviceKind, type Json } from './1797500000000-http-and-mqtt-device-tables/reshape';

const OLD_PROVIDER = 'custom';
const TABLES: Record<DeviceKind, string> = { http: 'http_device', mqtt: 'mqtt_device' };

/**
 * HTTP devices and MQTT devices are two kinds with a table each. Every row of `custom_device` moves to the table of
 * its kind with the same ID, name, timestamps and secrets (they stay encrypted as stored), in the definition of that
 * kind. The flow nodes that name the provider `custom` name `http` or `mqtt` instead, in the flows and in what stopped
 * flows remember. Then `custom_device` is dropped.
 *
 * `custom_device` is the table 1797200000000 creates, and its rows are HTTP only or MQTT only with one server. Only
 * databases that ran an earlier nightly build of that migration can hold a row that is not: it becomes the kind of its
 * first connection, and what belongs to the other kind or to another MQTT server is dropped without a word. A flow step
 * that used a dropped part then reports that the action, state or event of its device was not found.
 *
 * Running it again changes nothing, as `custom_device` is gone. A row whose ID is already in the table of its kind
 * fails the migration, which then changes nothing, rather than being dropped with `custom_device`. It cannot be undone:
 * `down` refuses.
 */
export class HttpAndMqttDeviceTables1797500000000 implements MigrationInterface {
  name = 'HttpAndMqttDeviceTables1797500000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    for (const table of Object.values(TABLES)) {
      await queryRunner.query(
        `CREATE TABLE IF NOT EXISTS "${table}" ("id" uuid NOT NULL, "name" text NOT NULL, "definition" jsonb NOT NULL, ` +
          `"createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), ` +
          `"updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), ` +
          `CONSTRAINT "PK_${table}" PRIMARY KEY ("id"))`,
      );
    }
    const [{ present }] = await queryRunner.query(`SELECT to_regclass('custom_device') IS NOT NULL AS "present"`);
    if (!present) return;

    const rows: { id: string; name: string; definition: Json; createdAt: Date; updatedAt: Date }[] =
      await queryRunner.query(`SELECT "id", "name", "definition", "createdAt", "updatedAt" FROM "custom_device"`);
    const kinds = new Map<string, DeviceKind>();
    for (const { id, name, definition, createdAt, updatedAt } of rows) {
      const moved = reshape(definition);
      kinds.set(id, moved.kind);
      await queryRunner.query(
        `INSERT INTO "${TABLES[moved.kind]}" ("id", "name", "definition", "createdAt", "updatedAt") ` +
          `VALUES ($1, $2, $3, $4, $5)`,
        [id, name, JSON.stringify(moved.definition), createdAt, updatedAt],
      );
    }
    await rewriteFlowNodes(queryRunner, kinds);
    await rewriteStoppedFlows(queryRunner, kinds);
    await queryRunner.query(`DROP TABLE "custom_device"`);
  }

  public async down(): Promise<void> {
    throw new Error(
      'This update cannot be undone: HTTP and MQTT devices have their own tables now. Restore the database backup made before it.',
    );
  }
}

async function rewriteFlowNodes(runner: QueryRunner, kinds: ReadonlyMap<string, DeviceKind>): Promise<void> {
  for (const kind of ['http', 'mqtt'] as const) {
    const ids = [...kinds].filter(([, of]) => of === kind).map(([id]) => id);
    if (ids.length === 0) continue;
    await runner.query(
      `UPDATE "resource_flow_node" SET "data" = jsonb_set("data", '{provider}', to_jsonb($1::text)) ` +
        `WHERE "data" ->> 'provider' = $2 AND "data" ->> 'deviceId' = ANY($3::text[])`,
      [kind, OLD_PROVIDER, ids],
    );
  }
}

/** The device nodes a stopped flow remembers; they are what its Devices page and the delete check read. */
async function rewriteStoppedFlows(runner: QueryRunner, kinds: ReadonlyMap<string, DeviceKind>): Promise<void> {
  const flows: { id: number; deviceNodes: { data: Json }[] }[] = await runner.query(
    `SELECT "id", "stopped" -> 'deviceNodes' AS "deviceNodes" FROM "flow" WHERE "stopped" IS NOT NULL ` +
      `AND "stopped" -> 'deviceNodes' @> '[{"data": {"provider": "custom"}}]'::jsonb ORDER BY "id"`,
  );
  for (const { id, deviceNodes } of flows) {
    const changed = deviceNodes.map((node) => {
      const kind = node.data.provider === OLD_PROVIDER ? kinds.get(String(node.data.deviceId)) : undefined;
      return kind ? { ...node, data: { ...node.data, provider: kind } } : node;
    });
    await runner.query(
      `UPDATE "flow" SET "stopped" = jsonb_set("stopped", '{deviceNodes}', $1::jsonb) WHERE "id" = $2`,
      [JSON.stringify(changed), id],
    );
  }
}
