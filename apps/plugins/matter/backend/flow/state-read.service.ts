// The Matter read state node: one value of a part, asked of the device now or as it was last reported. A device that does
// not answer is `unavailable`, and its last reported value is never passed off as the answer.
import type { AttributeReadResult, NodeStateSnapshot } from '@attraccess/matter-contract';
import { HttpException, Inject, Injectable } from '@nestjs/common';
import { SidecarClientError } from '../client/errors';
import { readFromDevice } from '../commands/attribute-read';
import { READ_DEADLINE_MS } from '../commands/read.service';
import { MatterConnectionService } from '../connection/connection.service';
import { MatterDeviceReadService, type LiveNode } from '../devices/live.service';
import { MatterEndpointStateService } from '../devices/state.service';
import { DEVICE_GONE, hasLeft } from './common-fields';
import { attributeKey, DeviceModel } from './device-model';
import { DeviceReads, ReadTimeoutError } from './device-reads';
import { isComputed, PART_GONE, VALUE_GONE, type OfferedValue } from './offers';
import { stateOutput, type StateOutput } from './output';
import { unavailable, type Reading, type UnavailableReason } from './reading';
import { targetOf, type Config, type Target } from './state-config';

/** What `work` gives before `deadline`, else null. */
async function within<T>(deadline: number, work: Promise<T>): Promise<T | null> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), Math.max(0, deadline - Date.now()));
  });
  try {
    return await Promise.race([work, late]);
  } finally {
    clearTimeout(timer);
  }
}

/** Why the device gave no answer. */
function failureReason(error: unknown): UnavailableReason {
  if (error instanceof ReadTimeoutError) return 'timeout';
  const code = error instanceof SidecarClientError ? error.code : null;
  if (code === 'timeout') return 'timeout';
  return code === 'device_unreachable' || code === 'not_found' ? 'device_unreachable' : 'sidecar_unavailable';
}

@Injectable()
export class MatterStateReadService {
  private readonly deviceReads: DeviceReads;

  constructor(
    @Inject(MatterConnectionService) connectionService: Pick<MatterConnectionService, 'connection'>,
    @Inject(MatterDeviceReadService) private readonly reads: Pick<MatterDeviceReadService, 'node'>,
    @Inject(MatterEndpointStateService) private readonly states: Pick<MatterEndpointStateService, 'snapshot' | 'view'>,
  ) {
    this.deviceReads = new DeviceReads((target, deadlineMs) =>
      readFromDevice(connectionService.connection, target, deadlineMs),
    );
  }

  /** Throws when the node is not configured, or its device, part or value is gone. */
  async read(config: Config): Promise<StateOutput> {
    const target = targetOf(config);
    if (!target) throw new Error('The Matter read state node is not configured.');
    // Looking the device up counts as well: it can take seconds when the device is slow.
    const deadline = Date.now() + READ_DEADLINE_MS;
    const live = await within(deadline, this.nodeOf(target));
    if (!live) return stateOutput(target, unavailable(null, 'sidecar_unavailable', target.offered.value.unit), null);
    const snapshot = await within(deadline, this.snapshotOf(live));
    const model = new DeviceModel(this.states, live, snapshot ?? emptySnapshot(live), '');
    const offered = model.offered(target.endpointId, target.ref);
    if (!offered) {
      const part = live.node.endpoints.some((endpoint) => endpoint.endpointId === target.endpointId);
      throw new Error(part ? VALUE_GONE : PART_GONE);
    }
    const asksDevice = config.readFrom !== 'last' && !isComputed(offered.value);
    const reading = asksDevice
      ? await this.fromDevice(target, offered, model, deadline)
      : this.lastKnown(target, model, snapshot);
    return stateOutput(target, reading, model);
  }

  private async nodeOf(target: Target): Promise<LiveNode | null> {
    try {
      return await this.reads.node(target.nodeId);
    } catch (error) {
      if (hasLeft(error)) throw new Error(DEVICE_GONE, { cause: error });
      if (error instanceof HttpException) return null;
      throw error;
    }
  }

  private snapshotOf(live: LiveNode): Promise<NodeStateSnapshot | null> {
    return this.states.snapshot(live).catch(() => null);
  }

  private lastKnown({ endpointId, ref }: Target, model: DeviceModel, snapshot: NodeStateSnapshot | null): Reading {
    const reading = model.reading(endpointId, ref);
    return reading && snapshot ? reading : unavailable(reading, 'sidecar_unavailable');
  }

  private async fromDevice(
    { nodeId, endpointId, ref }: Target,
    offered: OfferedValue,
    model: DeviceModel,
    deadline: number,
  ) {
    const before = model.reading(endpointId, ref);
    const missing = (reason: UnavailableReason) => ({ ...unavailable(before, reason), source: 'device_read' as const });
    const { clusterId, attributeId } = offered as { clusterId: number; attributeId: number };
    const limitMs = Math.max(1, deadline - Date.now());
    let answer: AttributeReadResult;
    try {
      answer = await this.deviceReads.read(nodeId, endpointId, { clusterId, attributeId }, limitMs);
    } catch (error) {
      return missing(failureReason(error));
    }
    const address = { endpointId, clusterId, attributeId };
    const found = answer.values.find((value) => attributeKey({ endpointId, ...value }) === attributeKey(address));
    if (!found) return missing('not_reported');
    const { observedAt } = answer;
    model.set({ ...address, value: found.value, observedAt });
    const reading = model.reading(endpointId, ref, { ...address, source: 'read' });
    if (reading?.available) return reading;
    // The device answered, but with nothing usable: say so, and what was known before.
    return { ...missing(reading?.reason ?? 'not_reported'), observedAt };
  }
}

const emptySnapshot = (live: LiveNode): NodeStateSnapshot =>
  ({
    fabricId: live.fabricId,
    nodeId: live.node.nodeId,
    health: live.health ?? { lastReportAt: null },
    attributes: [],
    truncated: false,
    takenAt: new Date(0).toISOString(),
  }) as unknown as NodeStateSnapshot;
