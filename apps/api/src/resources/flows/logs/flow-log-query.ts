import { BadRequestException } from '@nestjs/common';
import type { FlowOwnerRef } from '../flow-graph.port';
import type { NamedFlowsService } from '../named-flows.service';
import type { ResourceFlowLog } from '../dto/flow-log.dto';
import type { RecordedFlowLog, ResourceFlowLogEvent } from './flow-log-recorder.service';

const MAX_ID = 2_147_483_647;

/** The `flowId` filter of a log request: one value or several; undefined means every flow of the owner. */
export function parseFlowIdFilter(raw: unknown): number[] | undefined {
  if (raw === undefined || raw === '') return undefined;
  const values = (Array.isArray(raw) ? raw : [raw]).map((value) => Number(value));
  if (values.some((value) => !Number.isInteger(value) || value < 1 || value > MAX_ID)) {
    throw new BadRequestException('flowId must be a positive integer');
  }
  return [...new Set(values)];
}

/** The current names of the owner's flows. A `flowId` filter that names another owner's flow is a 404. */
export async function flowNamesOf(
  flows: NamedFlowsService,
  owner: FlowOwnerRef,
  filter: number[] | undefined,
): Promise<Map<number, string>> {
  const names = new Map((await flows.list(owner)).map((flow) => [flow.id, flow.name]));
  for (const flowId of filter ?? []) {
    // Same answer as for a flow that does not exist.
    await flows.get(owner, flowId);
  }
  return names;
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
