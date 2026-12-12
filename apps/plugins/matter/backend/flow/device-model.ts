// One watched device in memory: its structure, health and last reported attributes, kept current by the event stream.
// Its values go through the same normalizers as the device page, without asking the sidecar again.
import type { DeviceStatePayload, NodeHealth, NodeStateSnapshot } from '@attraccess/matter-contract';
import type { HealthState } from '../../shared/devices';
import { CLUSTER } from '../../shared/profiles';
import { factsOf, type LiveNode, type SidecarEndpoint } from '../devices/live.service';
import type { MatterEndpointStateService } from '../devices/state.service';
import type { EndpointActivity } from '../profiles/normalize';
import { titleOf } from './common-fields';
import { valuesOf, type OfferedValue } from './offers';
import { readingOf, type Reading, type ReadingSource } from './reading';

type Attribute = { endpointId: number; clusterId: number; attributeId: number };
type Stored = NodeStateSnapshot['attributes'][number] & { observedAt: string | null; notBefore: string };

const keyOf = ({ endpointId, clusterId, attributeId }: Attribute) => `${endpointId}.${clusterId}.${attributeId}`;
/** `Reachable` of Bridged Device Basic Information: whether the bridge reaches the device behind a part. */
const BRIDGED_REACHABLE = { clusterId: CLUSTER.bridgedDeviceBasicInformation, attributeId: 0x0011 };
const before = (a: string, b: string) => Date.parse(a) < Date.parse(b);

/** The report a reading follows from: the values of its attribute are current. */
export type Arrival = Pick<DeviceStatePayload, 'endpointId' | 'clusterId' | 'attributeId' | 'source'>;

export class DeviceModel {
  private readonly attributes = new Map<string, Stored>();
  private readonly activities = new Map<number, EndpointActivity | null>();
  /** The device left the fabric. */
  gone = false;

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

  /** The name people know the device by: the bridged device's on a bridged part, else the node's. */
  nameOf(endpointId: number | null): string {
    const facts = factsOf(this.live.node, endpointId);
    return titleOf({ nodeId: this.nodeId, nodeLabel: facts.nodeLabel, productName: facts.productName });
  }

  /** A fresh snapshot. The values of `pending` attributes stay: newer reports of them wait to be judged one by one. */
  replace(live: LiveNode, snapshot: NodeStateSnapshot, pending: ReadonlySet<string>): void {
    this.live = live;
    this.gone = false;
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

  /** The value a saved node names, or null when the device no longer has the part or the part the value. */
  offered(endpointId: number, ref: string): OfferedValue | null {
    const endpoint = this.live.node.endpoints.find((candidate) => candidate.endpointId === endpointId);
    return (endpoint && valuesOf(endpoint, 'read').find((value) => value.ref === ref)) ?? null;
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

  /** The value now; null when it is gone (see {@link offered}). `arrival` marks the report being judged. */
  reading(endpointId: number, ref: string, arrival?: Arrival): Reading | null {
    const offered = this.offered(endpointId, ref);
    if (!offered) return null;
    const snapshot = {
      fabricId: this.live.fabricId,
      nodeId: this.nodeId,
      health: this.live.health ?? { lastReportAt: null },
      attributes: [...this.attributes.values()].filter((attribute) => attribute.endpointId === endpointId),
      truncated: false,
      takenAt: this.watchedSince,
    } as unknown as NodeStateSnapshot;
    const view = this.states.view(this.live, endpointId, snapshot, this.activities.get(endpointId) ?? null);
    const state = view.capabilities
      .find((capability) => capability.key === offered.profile.key)
      ?.values.find((value) => value.key === offered.value.key);
    if (!state) return null;
    const { clusterId, attributeId } = offered;
    const stored =
      clusterId === null || attributeId === null
        ? undefined
        : this.attributes.get(keyOf({ endpointId, clusterId, attributeId }));
    const confirmed =
      arrival !== undefined &&
      arrival.endpointId === endpointId &&
      arrival.clusterId === clusterId &&
      arrival.attributeId === attributeId;
    const source: ReadingSource = confirmed && arrival.source === 'read' ? 'device_read' : 'subscription';
    return readingOf(offered, state, {
      // A fault outlives a pause of Matter, the values do not: until the device is heard, nobody knows if they still hold.
      health: this.healthState === 'faulted' && this.live.health?.lastAliveAt === null ? 'unknown' : this.healthState,
      partUnreachable: this.partUnreachable(endpointId),
      confirmed,
      observedAt: stored?.observedAt,
      source,
    });
  }
}

export const attributeKey = keyOf;
