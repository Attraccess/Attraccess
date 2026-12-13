// Asks a device for one of its values now. A device that does not answer makes it unavailable; what it reported before is
// only the last known value, never the answer.
import type { AttributeReadResult, NodeStateSnapshot } from '@attraccess/matter-contract';
import { unavailableReading, type DeviceReading, type DeviceReadRequest } from '@attraccess/plugins-backend-sdk';
import { HttpException, Inject, Injectable } from '@nestjs/common';
import { SidecarClientError } from '../client/errors';
import { readFromDevice } from '../commands/attribute-read';
import { MatterConnectionService } from '../connection/connection.service';
import { MatterDeviceReadService, type LiveNode } from '../devices/live.service';
import { MatterEndpointStateService } from '../devices/state.service';
import { attributeKey, DeviceModel, emptySnapshot } from './device-model';
import { DeviceReads, ReadTimeoutError } from './device-reads';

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
function failureReason(error: unknown): string {
  if (error instanceof ReadTimeoutError) return 'timeout';
  const code = error instanceof SidecarClientError ? error.code : null;
  if (code === 'timeout') return 'timeout';
  return code === 'device_unreachable' || code === 'not_found' ? 'device_unreachable' : 'provider_unavailable';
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

  async read({ deviceId, part, state, timeoutMs }: DeviceReadRequest): Promise<DeviceReading> {
    // Looking the device up counts as well: it can take seconds when the device is slow.
    const deadline = Date.now() + timeoutMs;
    const live = await within(deadline, this.nodeOf(deviceId));
    if (!live) return unavailableReading('provider_unavailable');
    const snapshot = await within(deadline, this.snapshotOf(live));
    const model = new DeviceModel(this.states, live, snapshot ?? emptySnapshot(live), '');
    return this.fromDevice(model, Number(part), state, deadline);
  }

  /** Null while nobody can say. */
  private async nodeOf(nodeId: string): Promise<LiveNode | null> {
    try {
      return await this.reads.node(nodeId);
    } catch (error) {
      if (error instanceof HttpException) return null;
      throw error;
    }
  }

  private snapshotOf(live: LiveNode): Promise<NodeStateSnapshot | null> {
    return this.states.snapshot(live).catch(() => null);
  }

  private async fromDevice(model: DeviceModel, endpointId: number, ref: string, deadline: number) {
    const found = model.readings(endpointId).find(({ offered }) => offered.ref === ref);
    const { clusterId, attributeId } = found?.offered ?? {};
    // Not a value of this part, or one that only the plugin works out.
    if (!found || typeof clusterId !== 'number' || typeof attributeId !== 'number') {
      return unavailableReading('not_reported', found?.reading);
    }
    const attribute = { clusterId, attributeId };
    let answer: AttributeReadResult;
    try {
      const limitMs = Math.max(1, deadline - Date.now());
      answer = await this.deviceReads.read(model.nodeId, endpointId, attribute, limitMs);
    } catch (error) {
      return unavailableReading(failureReason(error), found.reading);
    }
    const address = { endpointId, ...attribute };
    const given = answer.values.find((value) => attributeKey({ endpointId, ...value }) === attributeKey(address));
    if (!given) return unavailableReading('not_reported', found.reading);
    const { observedAt } = answer;
    model.set({ ...address, value: given.value, observedAt });
    const reading = model.reading(endpointId, ref, address);
    if (reading?.available) return reading;
    // The device answered, but with nothing usable: say so, and what was known before.
    return unavailableReading(reading?.reason ?? 'not_reported', found.reading, { observedAt });
  }
}
