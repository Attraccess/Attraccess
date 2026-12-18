// Reads the flows before the migration and writes them back converted or stopped.
import type { StoppedFlowRecord } from './types';
import { Logger } from '@nestjs/common';
import type { QueryRunner } from 'typeorm';
import type { Conversion, FlowResult, World } from './convert-flows';
import type { Encrypt } from './device-builder';
import { encryptorFor } from './encrypt';
import { LINK_IN, type Flow, type FlowEdge, type FlowNode } from './flows';
import { deviceNodesOf } from './stopped-device-nodes';

const logger = new Logger('DevicesInCore');

type NodeRow = FlowNode & { flowId: number; position: { x: number; y: number } };

async function ids(runner: QueryRunner, table: string): Promise<Set<number>> {
  const rows: { id: number }[] = await runner.query(`SELECT "id" FROM "${table}"`);
  return new Set(rows.map(({ id }) => Number(id)));
}

function grouped<T extends { flowId: number }>(rows: readonly T[]): Map<number, Omit<T, 'flowId'>[]> {
  const groups = new Map<number, Omit<T, 'flowId'>[]>();
  for (const { flowId, ...row } of rows) groups.set(flowId, [...(groups.get(flowId) ?? []), row]);
  return groups;
}

export async function readWorld(runner: QueryRunner): Promise<World> {
  const flows: Pick<Flow, 'id' | 'name' | 'resourceId'>[] = await runner.query(
    `SELECT "id", "name", "resourceId" FROM "flow" ORDER BY "id"`,
  );
  const nodes: NodeRow[] = await runner.query(
    `SELECT "id", "type", "data", "flowId", jsonb_build_object('x', "positionX", 'y', "positionY") AS "position" ` +
      `FROM "resource_flow_node" ORDER BY "flowId", "createdAt", "id"`,
  );
  const edges: (FlowEdge & { flowId: number })[] = await runner.query(
    `SELECT "id", "source", "sourceHandle", "target", "targetHandle", "flowId" ` +
      `FROM "resource_flow_edge" ORDER BY "flowId", "createdAt", "id"`,
  );
  const [nodesOf, edgesOf] = [grouped(nodes), grouped(edges)];
  const resources: { id: number; name: string }[] = await runner.query(`SELECT "id", "name" FROM "resource"`);
  const servers: { id: number; name: string }[] = await runner.query(`SELECT "id", "name" FROM "mqtt_server"`);
  return {
    flows: flows.map((flow) => ({
      ...flow,
      nodes: (nodesOf.get(flow.id) ?? []).map((node) => ({ ...node, data: node.data ?? {} })),
      edges: edgesOf.get(flow.id) ?? [],
    })),
    resourceNames: new Map(resources.map(({ id, name }) => [id, name])),
    servers: new Set(servers.map(({ id }) => Number(id))),
    serverNames: new Map(servers.map(({ id, name }) => [Number(id), name])),
    pcs: await ids(runner, 'companion_device'),
  };
}

/** Asks for the key only when there is something to encrypt. */
export function lazyEncrypt(secret: string | undefined): Encrypt {
  let encrypt: Encrypt | undefined;
  return (value) => {
    if (!secret) {
      throw new Error(
        'AUTH_SESSION_SECRET is missing. This update encrypts login data of flows with it; set the value the server runs with and start again.',
      );
    }
    encrypt ??= encryptorFor(secret);
    return encrypt(value);
  };
}

const describeFlow = ({ id, name, resourceId }: Flow, world: World): string => {
  const owner = resourceId === null ? 'global' : `resource "${world.resourceNames.get(resourceId) ?? ''}"`;
  return `"${name}" (ID ${id}, ${owner})`;
};

async function writeNodes(runner: QueryRunner, { old, nodes }: FlowResult): Promise<void> {
  const before = new Map(old.nodes.map((node) => [node.id, node]));
  for (const node of nodes) {
    const was = before.get(node.id);
    if (was?.type === node.type && JSON.stringify(was.data) === JSON.stringify(node.data)) continue;
    await runner.query(`UPDATE "resource_flow_node" SET "type" = $1, "data" = $2 WHERE "flowId" = $3 AND "id" = $4`, [
      node.type,
      JSON.stringify(node.data),
      old.id,
      node.id,
    ]);
  }
}

async function removeNodes(runner: QueryRunner, { old, removed }: FlowResult): Promise<void> {
  if (removed.length === 0) return;
  const nodeIds = removed.map(({ id }) => id);
  await runner.query(
    `DELETE FROM "resource_flow_edge" WHERE "flowId" = $1 AND ("source" = ANY($2) OR "target" = ANY($2))`,
    [old.id, nodeIds],
  );
  await runner.query(`DELETE FROM "resource_flow_node" WHERE "flowId" = $1 AND "id" = ANY($2)`, [old.id, nodeIds]);
}

async function stop(runner: QueryRunner, { old, nodes, problems }: FlowResult, encrypt: Encrypt): Promise<void> {
  const stopped: StoppedFlowRecord = {
    stoppedAt: new Date().toISOString(),
    canvas: encrypt(JSON.stringify({ nodes: old.nodes, edges: old.edges })),
    problems,
    receivers: old.nodes
      .filter(({ type }) => type === LINK_IN)
      .map(({ id, data }) => ({ nodeId: id, name: String(data.name ?? '').trim() })),
    deviceNodes: deviceNodesOf(nodes),
  };
  await runner.query(`UPDATE "flow" SET "stopped" = $1 WHERE "id" = $2`, [JSON.stringify(stopped), old.id]);
  await runner.query(`DELETE FROM "resource_flow_edge" WHERE "flowId" = $1`, [old.id]);
  await runner.query(`DELETE FROM "resource_flow_node" WHERE "flowId" = $1`, [old.id]);
}

/** One line per flow that is not what it was. Names and IDs only: settings may hold login data. */
function report(result: FlowResult, world: World): void {
  const flow = describeFlow(result.old, world);
  if (result.problems.length > 0) {
    const nodes = [...new Set(result.problems.map(({ nodeId, code }) => `${nodeId}: ${code}`))].join(', ');
    logger.warn(`Flow ${flow} could not be converted and is stopped until it is repaired (${nodes})`);
    return;
  }
  if (result.removed.length > 0) {
    const types = [...new Set(result.removed.map(({ type }) => type))].join(', ');
    logger.warn(`Flow ${flow} changed: ${result.removed.length} plugin node(s) were removed (${types})`);
  }
  if (result.converted) logger.log(`Flow ${flow} was converted to devices`);
  for (const { node, name } of result.noLongerRead) {
    logger.warn(
      `Flow ${flow}: node ${node.id} no longer takes "${name}" from the answer of the HTTP request before it`,
    );
  }
}

export async function writeConversion(
  runner: QueryRunner,
  world: World,
  { flows, devices }: Conversion,
  encrypt: Encrypt,
): Promise<void> {
  for (const { id, name, definition } of devices(encrypt)) {
    await runner.query(`INSERT INTO "custom_device" ("id", "name", "definition") VALUES ($1, $2, $3)`, [
      id,
      name,
      JSON.stringify(definition),
    ]);
  }
  for (const result of flows) {
    if (result.problems.length > 0) await stop(runner, result, encrypt);
    else {
      await removeNodes(runner, result);
      await writeNodes(runner, result);
    }
    report(result, world);
  }
}
