// An endpoint's current values and normalized capabilities, read live from the sidecar, with what Attraccess last asked
// for from the commands in memory.
import type { NodeStateSnapshot } from '@attraccess/matter-contract';
import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import type { EndpointStateView, HealthState, StateEntryView } from '../../shared/devices';
import type { Freshness } from '../../shared/profiles';
import { parseJson, canonicalJson } from '../commands/canonical';
import { MatterCommandRegistry, type CommandRecord } from '../commands/registry';
import { MatterConnectionService } from '../connection/connection.service';
import { capabilityStates, reachableFrom, BRIDGED_REACHABLE_STATE_KEY } from '../profiles/capabilities';
import type { EndpointActivity } from '../profiles/normalize';
import { matchInputOf } from '../profiles/endpoint-input';
import { matchProfiles } from '../profiles/matching';
import { liveReadError, MatterDeviceReadService, type LiveNode } from './live.service';
import { MatterObservedValues } from './observed.service';
import { stateKeyFor } from './profile';

/** A live subscription vouches for unchanged values; without one they may be outdated. */
const FRESHNESS: Record<HealthState, Freshness> = {
  reachable: 'fresh',
  sleeping: 'fresh',
  faulted: 'fresh',
  stale: 'stale',
  unreachable: 'stale',
  unknown: 'unknown',
};

const NOTHING_REQUESTED = { value: null, requestedAt: null, requestId: null };

function entryOf(
  stateKey: string,
  value: unknown,
  observedAt: string,
  freshness: Freshness,
  command: CommandRecord | undefined,
): StateEntryView {
  // A command's second state key (On/Off for a level) shows what the command implies for it, not its own value.
  const requestedValue =
    command && stateKey !== command.stateKeys[0] && command.impliedValue !== null
      ? command.impliedValue
      : command?.requestedValue;
  const confirmed = command?.result === 'confirmed' && canonicalJson(value) === requestedValue;
  return {
    stateKey,
    reported: { value, observedAt, quality: 'good', source: 'subscription_report' },
    freshness,
    requested:
      command && requestedValue !== undefined
        ? { value: parseJson(requestedValue), requestedAt: command.requestedAt, requestId: command.requestId }
        : NOTHING_REQUESTED,
    command: { state: command?.outcome ?? 'none' },
    confirmed,
    uncertainActuation: command?.uncertainActuation ?? false,
  };
}

function endpointOf(live: LiveNode, endpointId: number) {
  const endpoint = live.node.endpoints.find((candidate) => candidate.endpointId === endpointId);
  if (!endpoint) throw new NotFoundException('The device has no such endpoint.');
  return endpoint;
}

@Injectable()
export class MatterEndpointStateService {
  constructor(
    @Inject(MatterConnectionService) private readonly connectionService: MatterConnectionService,
    @Inject(MatterDeviceReadService) private readonly reads: MatterDeviceReadService,
    @Inject(MatterCommandRegistry) private readonly commands: MatterCommandRegistry,
    @Inject(MatterObservedValues) private readonly observed: MatterObservedValues,
  ) {}

  /** Every attribute of a node as the sidecar holds it now, read once for several of its endpoints. */
  async snapshot(live: { node: Pick<LiveNode['node'], 'nodeId'> }): Promise<NodeStateSnapshot> {
    try {
      return await this.connectionService.connection.request('nodes.state.get', {
        params: { nodeId: live.node.nodeId },
      });
    } catch (error) {
      throw liveReadError(error);
    }
  }

  /** The attributes of one endpoint as the sidecar holds them now, or as in `snapshot` when one was read already. */
  async entries(live: LiveNode, endpointId: number, snapshot?: NodeStateSnapshot): Promise<StateEntryView[]> {
    return this.entriesOf(live, endpointId, snapshot ?? (await this.snapshot(live)));
  }

  private entriesOf(live: LiveNode, endpointId: number, snapshot: NodeStateSnapshot): StateEntryView[] {
    const health = live.health?.state ?? 'unknown';
    const observedAt = snapshot.health.lastReportAt ?? snapshot.takenAt;
    // The newest command of each state key.
    const latest = new Map<string, CommandRecord>();
    for (const command of this.commands.ofEndpoint(live.node.nodeId, endpointId)) {
      for (const key of command.stateKeys) latest.set(key, command);
    }
    return snapshot.attributes
      .filter((attribute) => attribute.endpointId === endpointId)
      .flatMap((attribute) => {
        const stateKey = stateKeyFor(attribute.clusterId, attribute.attributeId);
        return stateKey === null
          ? []
          : [entryOf(stateKey, attribute.value, observedAt, FRESHNESS[health], latest.get(stateKey))];
      })
      .sort((a, b) => a.stateKey.localeCompare(b.stateKey));
  }

  async read(nodeId: string, endpointId: number): Promise<EndpointStateView> {
    return this.readLive(await this.reads.node(nodeId), endpointId);
  }

  /** The same, for a node already read from the sidecar (and its attributes, when `snapshot` is given). */
  async readLive(live: LiveNode, endpointId: number, snapshot?: NodeStateSnapshot): Promise<EndpointStateView> {
    endpointOf(live, endpointId);
    return this.view(live, endpointId, snapshot ?? (await this.snapshot(live)));
  }

  /** The state of an endpoint from attributes already read. `activity`: what the plugin observed there, by default now. */
  view(
    live: LiveNode,
    endpointId: number,
    snapshot: NodeStateSnapshot,
    activity: EndpointActivity | null = this.observed.activity(live.fabricId, live.node.nodeId, endpointId),
  ): EndpointStateView {
    const nodeId = live.node.nodeId;
    const endpoint = endpointOf(live, endpointId);
    const states = this.entriesOf(live, endpointId, snapshot);
    const reachable = states.find((entry) => entry.stateKey === BRIDGED_REACHABLE_STATE_KEY)?.reported.value;
    const capabilities = capabilityStates(
      matchProfiles(matchInputOf(endpoint)),
      states.map((entry) => ({
        stateKey: entry.stateKey,
        reported: entry.reported,
        freshness: entry.freshness,
        fault: null,
        uncertainActuation: entry.uncertainActuation,
        counterEvent: this.observed.counterEvent(live.fabricId, nodeId, endpointId, entry.stateKey),
      })),
      {
        vendorId: live.node.vendorId,
        productId: live.node.productId,
        health: live.health ? { state: live.health.state, since: live.health.stateSince } : null,
        endpointReachable: reachableFrom(reachable) ?? endpoint.bridged?.reachable ?? null,
        activity,
      },
    );
    return { nodeId, endpointId, states, capabilities };
  }
}
