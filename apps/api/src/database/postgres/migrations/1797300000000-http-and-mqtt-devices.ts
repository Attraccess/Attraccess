import { Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { MigrationInterface, QueryRunner } from 'typeorm';
import { routeNode, missingDeviceKind, type DeviceRoute } from './1797300000000-http-and-mqtt-devices/rewrite-nodes';
import {
  keeperOf,
  splitDefinition,
  type Json,
  type Unit,
} from './1797300000000-http-and-mqtt-devices/split-definition';

const logger = new Logger('HttpAndMqttDevices');
const OLD_PROVIDER = 'custom';
const MAX_NAME = 200;

/**
 * HTTP devices and MQTT devices become two kinds of device. Every device gets a `kind`, and its flow nodes name the
 * provider `http` or `mqtt` instead of `custom`.
 *
 * A device that uses HTTP and MQTT, or more than one MQTT server, is split: its definition is cut
 * into devices that are HTTP only or MQTT only with one server each, named `<name> (HTTP)`, `<name> (MQTT)` or
 * `<name> (MQTT <server>)`. The one with most states and actions (the HTTP one on a tie) keeps the ID; the others get
 * new IDs. Secrets stay encrypted as they are and go to the device that uses them. A flow node follows the state,
 * event or action it names. A node that names nothing a device can be told by (a health node, a key that is gone)
 * stays with the device that kept the ID and is counted in the notice. Names, IDs and counts are logged and kept in
 * `device_split_notice` until an administrator dismisses it; secrets and settings are never logged.
 *
 * Running it again changes nothing: only devices without a `kind` are converted. It cannot be undone: halves of a split
 * device cannot be joined again, so `down` refuses.
 */
export class HttpAndMqttDevices1797300000000 implements MigrationInterface {
  name = 'HttpAndMqttDevices1797300000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "custom_device" ADD COLUMN IF NOT EXISTS "kind" character varying(10)`);
    await queryRunner.query(
      `CREATE TABLE IF NOT EXISTS "device_split_notice" ("id" SERIAL NOT NULL, "name" text NOT NULL, ` +
        `"httpDeviceId" uuid, "mqttDeviceId" uuid, "otherMqttDeviceIds" jsonb NOT NULL DEFAULT '[]', ` +
        `"unresolvedNodes" integer, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), ` +
        `CONSTRAINT "PK_device_split_notice" PRIMARY KEY ("id"))`,
    );
    const routes = await convertDevices(queryRunner);
    const unresolved = await rewriteResourceNodes(queryRunner, routes);
    await rewriteStoppedFlows(queryRunner, routes, unresolved);
    await recordSplits(queryRunner, routes, unresolved);
    await queryRunner.query(`ALTER TABLE "custom_device" ALTER COLUMN "kind" SET NOT NULL`);
  }

  public async down(): Promise<void> {
    throw new Error(
      'This update cannot be undone: devices that used HTTP and MQTT were split in two. Restore the database backup made before it.',
    );
  }
}

type DeviceRow = { id: string; name: string; definition: Json; createdAt: Date; updatedAt: Date };
interface Split extends DeviceRoute {
  name: string;
}

const nameFor = (name: string, suffix: string): string =>
  `${name.slice(0, Math.max(0, MAX_NAME - suffix.length - 1))} ${suffix}`;

/** Names of the devices of a split: HTTP, MQTT, or MQTT with its server when there are several. */
function namesOf(name: string, units: readonly Unit[], serverNames: ReadonlyMap<number, string>): string[] {
  const mqtt = units.filter(({ kind }) => kind === 'mqtt');
  return units.map(({ kind, serverId }) => {
    if (kind === 'http') return nameFor(name, '(HTTP)');
    if (mqtt.length === 1) return nameFor(name, '(MQTT)');
    return nameFor(name, `(MQTT ${serverNames.get(serverId ?? -1) ?? serverId ?? ''})`);
  });
}

async function convertDevices(runner: QueryRunner): Promise<Map<string, Split>> {
  const rows: DeviceRow[] = await runner.query(
    `SELECT "id", "name", "definition", "createdAt", "updatedAt" FROM "custom_device" WHERE "kind" IS NULL ORDER BY "name", "id"`,
  );
  const servers: { id: number; name: string }[] = await runner.query(`SELECT "id", "name" FROM "mqtt_server"`);
  const serverNames = new Map(servers.map(({ id, name }) => [Number(id), name]));
  const routes = new Map<string, Split>();
  for (const row of rows) {
    const units = splitDefinition(row.definition);
    const keeper = keeperOf(units);
    const isSplit = units.length > 1;
    const names = isSplit ? namesOf(row.name, units, serverNames) : [row.name];
    const ids = units.map((_, index) => (index === keeper ? row.id : randomUUID()));
    for (const [index, unit] of units.entries()) {
      const values = [ids[index], unit.kind, names[index], JSON.stringify(unit.definition)];
      if (index === keeper) {
        await runner.query(
          `UPDATE "custom_device" SET "kind" = $2, "name" = $3, "definition" = $4 WHERE "id" = $1`,
          values,
        );
      } else {
        await runner.query(
          `INSERT INTO "custom_device" ("id", "kind", "name", "definition", "createdAt", "updatedAt") VALUES ($1, $2, $3, $4, $5, $6)`,
          [...values, row.createdAt, row.updatedAt],
        );
      }
    }
    if (isSplit)
      logger.log(
        `Device "${row.name}" (ID ${row.id}) was split: ${names.map((n, i) => `"${n}" (ID ${ids[i]})`).join(', ')}`,
      );
    routes.set(row.id, {
      name: row.name,
      original: row.id,
      keeper,
      devices: units.map((unit, index) => ({ id: ids[index], kind: unit.kind, units: unit })),
    });
  }
  return routes;
}

/** The nodes that count as unresolved, by the ID of the old device. */
type Unresolved = Map<string, number>;
const countUnresolved = (counts: Unresolved, original: string) => counts.set(original, (counts.get(original) ?? 0) + 1);

/** Where a node goes; a device that does not exist (any more) gets the provider its node fits. */
function routed(routes: ReadonlyMap<string, Split>, type: string, data: Json, counts: Unresolved): Json {
  const deviceId = typeof data.deviceId === 'string' ? data.deviceId : '';
  const route = routes.get(deviceId);
  if (!route) return { ...data, provider: missingDeviceKind(type, data) };
  const target = routeNode(route, type, data);
  if (target.unresolved) countUnresolved(counts, route.original);
  return { ...data, provider: target.provider, deviceId: target.deviceId };
}

async function rewriteResourceNodes(runner: QueryRunner, routes: ReadonlyMap<string, Split>): Promise<Unresolved> {
  const counts: Unresolved = new Map();
  const nodes: { flowId: number; id: string; type: string; data: Json }[] = await runner.query(
    `SELECT "flowId", "id", "type", "data" FROM "resource_flow_node" WHERE "data" ->> 'provider' = $1 ORDER BY "flowId", "id"`,
    [OLD_PROVIDER],
  );
  for (const { flowId, id, type, data } of nodes) {
    await runner.query(`UPDATE "resource_flow_node" SET "data" = $1 WHERE "flowId" = $2 AND "id" = $3`, [
      JSON.stringify(routed(routes, type, data, counts)),
      flowId,
      id,
    ]);
  }
  return counts;
}

/** What a stopped flow uses of devices; it does not keep which state a node reads, so those stay with one device. */
async function rewriteStoppedFlows(
  runner: QueryRunner,
  routes: ReadonlyMap<string, Split>,
  counts: Unresolved,
): Promise<void> {
  const flows: { id: number; deviceNodes: { nodeId: string; type: string; data: Json }[] }[] = await runner.query(
    `SELECT "id", "stopped" -> 'deviceNodes' AS "deviceNodes" FROM "flow" WHERE "stopped" IS NOT NULL ` +
      `AND "stopped" -> 'deviceNodes' @> '[{"data": {"provider": "custom"}}]'::jsonb ORDER BY "id"`,
  );
  for (const { id, deviceNodes } of flows) {
    const changed = deviceNodes.map((node) =>
      node.data.provider === OLD_PROVIDER ? { ...node, data: routed(routes, node.type, node.data, counts) } : node,
    );
    await runner.query(
      `UPDATE "flow" SET "stopped" = jsonb_set("stopped", '{deviceNodes}', $1::jsonb) WHERE "id" = $2`,
      [JSON.stringify(changed), id],
    );
  }
}

async function recordSplits(
  runner: QueryRunner,
  routes: ReadonlyMap<string, Split>,
  counts: Unresolved,
): Promise<void> {
  for (const { name, original, devices } of routes.values()) {
    if (devices.length < 2) continue;
    const http = devices.find(({ kind }) => kind === 'http');
    const [mqtt, ...others] = devices.filter(({ kind }) => kind === 'mqtt');
    const unresolved = counts.get(original) ?? 0;
    await runner.query(
      `INSERT INTO "device_split_notice" ("name", "httpDeviceId", "mqttDeviceId", "otherMqttDeviceIds", "unresolvedNodes") ` +
        `VALUES ($1, $2, $3, $4, $5)`,
      [name, http?.id ?? null, mqtt?.id ?? null, JSON.stringify(others.map(({ id }) => id)), unresolved || null],
    );
    if (unresolved > 0) {
      logger.warn(
        `Device "${name}": ${unresolved} flow node(s) could not be assigned to one half and stayed with ID ${original}`,
      );
    }
  }
}
