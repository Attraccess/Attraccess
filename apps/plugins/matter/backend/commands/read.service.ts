import { MAX_READ_ATTRIBUTES } from '@attraccess/matter-contract';
import { Inject, Injectable } from '@nestjs/common';
import type { EndpointStateView } from '../../shared/devices';
import { SidecarClientError } from '../client/errors';
import { MatterConnectionService } from '../connection/connection.service';
import { MatterDeviceReadService } from '../devices/live.service';
import { MatterEndpointStateService } from '../devices/state.service';
import { matchInputOf } from '../profiles/endpoint-input';
import { matchProfiles } from '../profiles/matching';
import { readEvents, readFromDevice } from './attribute-read';
import { MatterCommandService } from './command.service';
import { readNode } from './node-reader';
import { findTarget } from './validation';

export const READ_DEADLINE_MS = 5_000;

export type ReadFailureReason =
  'read_in_flight' | 'sidecar_unavailable' | 'sidecar_incompatible' | 'device_unreachable' | 'timeout';

export class EndpointReadError extends Error {
  constructor(
    readonly reason: ReadFailureReason,
    message: string,
  ) {
    super(message);
    this.name = 'EndpointReadError';
  }
}

function failureOf(error: unknown): EndpointReadError {
  const code = error instanceof SidecarClientError ? error.code : null;
  if (code === 'unsupported_capability') {
    return new EndpointReadError('sidecar_incompatible', 'This Matter sidecar cannot read values on demand.');
  }
  if (code === 'device_unreachable' || code === 'not_found') {
    return new EndpointReadError('device_unreachable', 'The device did not answer.');
  }
  if (code === 'timeout') return new EndpointReadError('timeout', 'The device did not answer in time.');
  return new EndpointReadError('sidecar_unavailable', 'The Matter sidecar is not available.');
}

/** "Read now": the values of an endpoint's profiles, fresh from the device. Non-physical; one read per node at a time. */
@Injectable()
export class MatterEndpointReadService {
  private readonly reading = new Set<string>();

  constructor(
    @Inject(MatterConnectionService) private readonly connectionService: MatterConnectionService,
    @Inject(MatterDeviceReadService) private readonly reads: Pick<MatterDeviceReadService, 'node'>,
    @Inject(MatterEndpointStateService) private readonly state: Pick<MatterEndpointStateService, 'read'>,
    @Inject(MatterCommandService) private readonly commands: Pick<MatterCommandService, 'report'>,
  ) {}

  /** Throws `CommandRefusedError` for an unknown endpoint and `EndpointReadError` when nothing could be read. */
  async read(nodeId: string, endpointId: number): Promise<EndpointStateView> {
    if (this.reading.has(nodeId)) {
      throw new EndpointReadError('read_in_flight', 'A read of this device is already running.');
    }
    this.reading.add(nodeId);
    try {
      const { endpoint } = await findTarget(
        {
          connection: () => this.connectionService.connection.status(),
          node: (id) => readNode(this.reads, id),
        },
        nodeId,
        endpointId,
      );
      const attributes = new Map<string, { clusterId: number; attributeId: number }>();
      for (const match of matchProfiles(matchInputOf(endpoint))) {
        for (const { clusterId, attributeId, listed } of match.values) {
          if (clusterId === null || attributeId === null || !listed) continue;
          attributes.set(`${clusterId}.${attributeId}`, { clusterId, attributeId });
        }
      }
      const all = [...attributes.values()];
      for (let from = 0; from < all.length; from += MAX_READ_ATTRIBUTES) {
        const target = { nodeId, endpointId, attributes: all.slice(from, from + MAX_READ_ATTRIBUTES) };
        let read;
        try {
          read = await readFromDevice(this.connectionService.connection, target, READ_DEADLINE_MS);
        } catch (error) {
          throw failureOf(error);
        }
        for (const payload of readEvents(read)) await this.commands.report(payload);
      }
      return await this.state.read(nodeId, endpointId);
    } finally {
      this.reading.delete(nodeId);
    }
  }
}
