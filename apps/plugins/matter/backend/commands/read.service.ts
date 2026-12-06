import { MAX_READ_ATTRIBUTES } from '@attraccess/matter-contract';
import type { PluginContext } from '@attraccess/plugins-backend-sdk';
import { Inject, Injectable } from '@nestjs/common';
import { SidecarClientError } from '../client/errors';
import { MatterConnectionService } from '../connection/connection.service';
import { MatterStateService } from '../devices/state.service';
import type { StateEntryView } from '../devices/state-machine';
import { PLUGIN_CONTEXT } from '../plugin-context';
import { matterStorage } from '../plugin-storage/access';
import { matchInputOf } from '../profiles/endpoint-input';
import { matchProfiles } from '../profiles/matching';
import type { CapabilityState } from '../../shared/profiles';
import { readEvents, readFromDevice } from './attribute-read';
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

export type EndpointReadView = { endpointRef: string; states: StateEntryView[]; capabilities: CapabilityState[] };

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
    @Inject(PLUGIN_CONTEXT) private readonly context: PluginContext,
    @Inject(MatterConnectionService) private readonly connectionService: MatterConnectionService,
    @Inject(MatterStateService) private readonly state: MatterStateService,
  ) {}

  /** Throws `CommandRefusedError` for an unknown endpoint and `EndpointReadError` when nothing could be read. */
  async read(endpointRef: string): Promise<EndpointReadView> {
    const { tables } = matterStorage(this.context);
    const { endpoint, node } = await findTarget(tables, endpointRef);
    if (this.reading.has(node.id)) {
      throw new EndpointReadError('read_in_flight', 'A read of this device is already running.');
    }
    this.reading.add(node.id);
    try {
      const clusters = await tables.endpointClusters.find({ where: { endpointRef: endpoint.id, removedAt: null } });
      const attributes = new Map<string, { clusterId: number; attributeId: number }>();
      for (const match of matchProfiles(matchInputOf(endpoint, clusters))) {
        for (const { clusterId, attributeId, listed } of match.values) {
          if (clusterId === null || attributeId === null || !listed) continue;
          attributes.set(`${clusterId}.${attributeId}`, { clusterId, attributeId });
        }
      }
      const all = [...attributes.values()];
      for (let from = 0; from < all.length; from += MAX_READ_ATTRIBUTES) {
        const target = {
          nodeId: node.nodeId,
          endpointId: endpoint.endpointId,
          attributes: all.slice(from, from + MAX_READ_ATTRIBUTES),
        };
        let read;
        try {
          read = await readFromDevice(this.connectionService.connection, target, READ_DEADLINE_MS);
        } catch (error) {
          throw failureOf(error);
        }
        await this.state.ingest(readEvents(read));
      }
      return { endpointRef: endpoint.id, ...(await this.state.readCapabilities(endpoint)) };
    } finally {
      this.reading.delete(node.id);
    }
  }
}
