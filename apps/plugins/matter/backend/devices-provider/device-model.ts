// One watched device in memory: its structure, health and last reported attributes, kept current by the event stream.
// Its values go through the same normalizers as the device page, without asking the sidecar again.
import type { DeviceStatePayload, NodeHealth, NodeStateSnapshot } from '@attraccess/matter-contract';
import type { DeviceReading } from '@attraccess/plugins-backend-sdk';
import type { HealthState } from '../../shared/devices';
import { CLUSTER, type CapabilityState } from '../../shared/profiles';
import type { LiveNode, SidecarEndpoint } from '../devices/live.service';
import type { MatterEndpointStateService } from '../devices/state.service';
import type { EndpointActivity } from '../profiles/normalize';
import { valuesOf, type OfferedValue } from './offers';
import { readingOf } from './reading';

type Attribute = { endpointId: number; clusterId: number; attributeId: number };
type Stored = NodeStateSnapshot['attributes'][number] & { observedAt: string | null; notBefore: string };

const keyOf = ({ endpointId, clusterId, attributeId }: Attribute) => `${endpointId}.${clusterId}.${attributeId}`;
/** `Reachable` of Bridged Device Basic Information: whether the bridge reaches the device behind a part. */
const BRIDGED_REACHABLE = { clusterId: CLUSTER.bridgedDeviceBasicInformation, attributeId: 0x0011 };
const before = (a: string, b: string) => Date.parse(a) < Date.parse(b);

/** The attribute a reading follows from: its values are current. */
export type Arrival = Attribute;

export type OfferedReading = { offered: OfferedValue; reading: DeviceReading };

/** A device as it can be described while nobody says what its values are. */
export const emptySnapshot = (live: LiveNode): NodeStateSnapshot =>
  ({
    fabricId: live.fabricId,
    nodeId: live.node.nodeId,
    health: live.health ?? { lastReportAt: null },
    attributes: [],
    truncated: false,
    takenAt: new Date(0).toISOString(),
  }) as unknown as NodeStateSnapshot;

export class DeviceModel {
  private readonly attributes = new Map<string, Stored>();
  private readonly activities = new Map<number, EndpointActivity | null>();

  constructor(
    private readonly states: Pick<MatterEndpointStateService, 'view'>,
    private live: LiveNode,
    snapshot: NodeStateSnapshot,
    /** When this process first saw the device (the sidecar's clock): nothing before it was watched. */
    readonly watchedSince: string,
  ) {
    this.replaceAttributes(snapshot, new Set());
  }

  get nodeId(): string {
    return this.live.node.nodeId;
  }
  get node(): LiveNode['node'] {
    return this.live.node;
  }
  get health(): NodeHealth | undefined {
    return this.live.health;
  }
  get healthState(): HealthState {
    return this.live.health?.state ?? 'unknown';
  }

  /** A fresh snapshot. The values of `pending` attributes stay: newer reports of them wait to be judged one by one. */
  replace(live: LiveNode, snapshot: NodeStateSnapshot, pending: ReadonlySet<string>): void {
    this.live = live;
    this.replaceAttributes(snapshot, pending);
  }

  private replaceAttributes(snapshot: NodeStateSnapshot, pending: ReadonlySet<string>): void {
    for (const key of [...this.attributes.keys()]) if (!pending.has(key)) this.attributes.delete(key);
    for (const attribute of snapshot.attributes) {
      const key = keyOf(attribute);
      if (this.attributes.has(key)) continue;
      const observedAt = snapshot.health.lastReportAt;
      this.attributes.set(key, { ...attribute, observedAt, notBefore: snapshot.takenAt });
    }
  }

  /** The structure and names as they are now; the health and the values come from the stream. */
  restructure(live: LiveNode): void {
    this.live = { ...live, health: this.live.health ?? live.health };
  }

  /** Applies a report; false when it is older than what is known. A fault leaves the value unknown until the next one. */
  apply(payload: DeviceStatePayload): boolean {
    const key = keyOf(payload);
    const known = this.attributes.get(key);
    const { endpointId, clusterId, attributeId, value, observedAt } = payload;
    if (before(observedAt, known?.notBefore ?? this.watchedSince)) return false;
    const next = { endpointId, clusterId, attributeId, value, observedAt, notBefore: observedAt };
    if (payload.fault) this.attributes.delete(key);
    else this.attributes.set(key, next);
    return true;
  }

  /** Sets one attribute to what the device just answered. */
  set({ observedAt, ...attribute }: Attribute & { value: Stored['value']; observedAt: string }): void {
    this.attributes.set(keyOf(attribute), { ...attribute, observedAt, notBefore: observedAt });
  }

  /** Applies a health report; false when it is older than the known one. Silence moves only `stateSince`. */
  applyHealth(report: NodeHealth): boolean {
    const known = this.live.health;
    if (known && (before(report.changedAt, known.changedAt) || before(report.stateSince, known.stateSince)))
      return false;
    this.live = { ...this.live, health: report };
    return true;
  }

  setActivity(endpointId: number, activity: EndpointActivity | null): void {
    this.activities.set(endpointId, activity);
  }

  /** The endpoint and those it is a part of. */
  private withParents(endpointId: number): SidecarEndpoint[] {
    const chain: SidecarEndpoint[] = [];
    let next: number | null = endpointId;
    while (next !== null) {
      const found = this.live.node.endpoints.find((endpoint) => endpoint.endpointId === next);
      if (!found || chain.includes(found)) break;
      chain.push(found);
      next = found.parentEndpointId;
    }
    return chain;
  }

  /** Whether the bridge says it cannot reach the device `endpointId` belongs to. */
  private partUnreachable(endpointId: number): boolean {
    return this.withParents(endpointId).some((endpoint) => {
      if (!endpoint.bridged) return false;
      const reported = this.attributes.get(keyOf({ endpointId: endpoint.endpointId, ...BRIDGED_REACHABLE }))?.value;
      return (typeof reported === 'boolean' ? reported : endpoint.bridged.reachable) === false;
    });
  }

  /** Whether a report says if the device behind `endpointId` can be reached, which decides for all of its values. */
  decidesReach(arrival: Arrival, endpointId: number): boolean {
    const { clusterId, attributeId } = arrival;
    if (clusterId !== BRIDGED_REACHABLE.clusterId || attributeId !== BRIDGED_REACHABLE.attributeId) return false;
    return this.withParents(endpointId).some((part) => part.endpointId === arrival.endpointId);
  }

  /** The endpoint's matched profiles with their values now, as the device page shows them. */
  capabilities(endpointId: number): CapabilityState[] {
    const snapshot = {
      fabricId: this.live.fabricId,
      nodeId: this.nodeId,
      health: this.live.health ?? { lastReportAt: null },
      attributes: [...this.attributes.values()].filter((attribute) => attribute.endpointId === endpointId),
      truncated: false,
      takenAt: this.watchedSince,
    } as unknown as NodeStateSnapshot;
    return this.states.view(this.live, endpointId, snapshot, this.activities.get(endpointId) ?? null).capabilities;
  }

  /** Every value the endpoint offers, as it is now. `arrival` marks the report being judged. */
  readings(endpointId: number, arrival?: Arrival): OfferedReading[] {
    const endpoint = this.live.node.endpoints.find((candidate) => candidate.endpointId === endpointId);
    const values = endpoint ? valuesOf(endpoint) : [];
    if (values.length === 0) return [];
    const capabilities = this.capabilities(endpointId);
    // A fault outlives a pause of Matter, the values do not: until the device is heard, nobody knows if they still hold.
    const health =
      this.healthState === 'faulted' && this.live.health?.lastAliveAt === null ? 'unknown' : this.healthState;
    const partUnreachable = this.partUnreachable(endpointId);
    return values.flatMap((offered) => {
      const state = capabilities
        .find((capability) => capability.key === offered.profile.key)
        ?.values.find((value) => value.key === offered.value.key);
      if (!state) return [];
      const { clusterId, attributeId } = offered;
      const key = clusterId === null || attributeId === null ? null : keyOf({ endpointId, clusterId, attributeId });
      const reading = readingOf(offered, state, {
        health,
        partUnreachable,
        confirmed: arrival !== undefined && keyOf(arrival) === key,
        observedAt: key === null ? undefined : this.attributes.get(key)?.observedAt,
      });
      return [{ offered, reading }];
    });
  }

  /** One value now; null when the device no longer has the part or the part the value. */
  reading(endpointId: number, ref: string, arrival?: Arrival): DeviceReading | null {
    return this.readings(endpointId, arrival).find(({ offered }) => offered.ref === ref)?.reading ?? null;
  }
}

export const attributeKey = keyOf;
