import { BadRequestException } from '@nestjs/common';
import type { FlowOwnerRef } from '../flow-graph.port';
import type { NamedFlowsService } from '../named-flows.service';
import type { ResourceFlowLog } from '../dto/flow-log.dto';
import type { RecordedFlowLog, ResourceFlowLogEvent } from './flow-log-recorder.service';

const MAX_ID = 2_147_483_647;
/** A log request names at most this many flows. */
const MAX_FLOW_FILTER = 100;

/** The `flowId` filter of a log request: one value or several; undefined means every flow of the owner. */
export function parseFlowIdFilter(raw: unknown): number[] | undefined {
  if (raw === undefined || raw === '') return undefined;
  const values = (Array.isArray(raw) ? raw : [raw]).map((value) => Number(value));
  if (values.some((value) => !Number.isInteger(value) || value < 1 || value > MAX_ID)) {
    throw new BadRequestException('flowId must be a positive integer');
  }
  const flowIds = [...new Set(values)];
  if (flowIds.length > MAX_FLOW_FILTER) {
    throw new BadRequestException(`At most ${MAX_FLOW_FILTER} flowId values are allowed`);
  }
  return flowIds;
}

/** The current names of the owner's flows. A `flowId` filter that names another owner's flow is a 404. */
export async function flowNamesOf(
  flows: NamedFlowsService,
  owner: FlowOwnerRef,
  filter: number[] | undefined,
): Promise<Map<number, string>> {
  const names = new Map((await flows.list(owner)).map((flow) => [flow.id, flow.name]));
  for (const flowId of filter ?? []) {
    // Same answer as for a flow that does not exist; a listed flow needs no second lookup.
    if (!names.has(flowId)) await flows.get(owner, flowId);
  }
  return names;
}

/**
 * The flow names of a live log stream. A flow created or renamed after the stream opened is read again on its first
 * entry; a flow that is gone (deleted) is looked up once, not on every entry. A failed read keeps the names it has.
 */
export function liveFlowNames(
  load: () => Promise<Map<number, string>>,
  initial: Map<number, string> = new Map(),
): (flowId: number) => Promise<Map<number, string>> {
  let names = initial;
  const missing = new Set<number>();
  return async (flowId) => {
    if (names.has(flowId) || missing.has(flowId)) return names;
    try {
      names = await load();
    } catch {
      // Keep the names it has; the next entry of this flow tries again.
      return names;
    }
    if (!names.has(flowId)) missing.add(flowId);
    return names;
  };
}

export function withFlowName(log: RecordedFlowLog, names: Map<number, string>): ResourceFlowLog {
  return { ...log, flowName: names.get(log.flowId) ?? `Flow ${log.flowId}` };
}

/** Keeps the entries of the chosen flows and names their flow; keep-alive pings pass. */
export function shapeLogEvent(
  event: ResourceFlowLogEvent,
  filter: number[] | undefined,
  names: Map<number, string>,
): { data: ResourceFlowLog | { keepalive: true } } | null {
  if ('keepalive' in event.data) return { data: event.data };
  const log = event.data;
  if (filter && !filter.includes(log.flowId)) return null;
  return { data: withFlowName(log, names) };
}
