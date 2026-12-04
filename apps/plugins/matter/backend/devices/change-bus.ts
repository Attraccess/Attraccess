import type { DeviceEventPayload } from '@attraccess/matter-contract';
import { Injectable } from '@nestjs/common';
import { Subject, type Observable } from 'rxjs';
import type { HealthState } from './entities';

/** Something the device views would now answer differently. Carries no data: readers refetch through REST. */
export type MatterChange =
  | { kind: 'inventory' }
  | { kind: 'state'; endpointRef: string }
  | { kind: 'health'; nodeRef: string }
  | { kind: 'history'; nodeRef: string };

/**
 * How the plugin learned of a device event. `live`: delivered by the subscription as it happened. `priming`: delivered
 * by a new subscription's first report. `recovered`: fetched by a recovery read after observation broke.
 */
export type EventObservation = 'live' | 'priming' | 'recovered';

/**
 * A Matter event of a node the plugin manages, after deduplication: each one is published once, whatever path it came
 * by. `id` is stable (fabric ID, node ID, event number) and is the idempotency key for consumers such as flows.
 */
export type MatterDeviceEvent = {
  id: string;
  nodeRef: string;
  endpointRef: string | null;
  observation: EventObservation;
  event: DeviceEventPayload;
};

/** A reported value that changed live without a command of the plugin in flight. */
export type MatterExternalChange = {
  nodeRef: string;
  endpointRef: string;
  stateKey: string;
  value: unknown;
  previousValue: unknown;
  observedAt: string;
};

/** A node's derived health changed. */
export type MatterHealthChange = { nodeRef: string; state: HealthState; previous: HealthState | null };

/** The stable ID of a Matter event: unique per fabric and node, monotonic per node across device restarts. */
export const deviceEventId = (event: Pick<DeviceEventPayload, 'fabricId' | 'nodeId' | 'eventNumber'>): string =>
  `event:${event.fabricId}:${event.nodeId}:${event.eventNumber}`;

/**
 * In-process notifications from the services that change nodes, endpoints or state to the live-update topics, and the
 * typed device-event bus later features (flows, notifications) subscribe to. A service calls it after its transaction
 * committed; `changes` carries no data, so a live-update notification can never carry more than "this changed".
 */
@Injectable()
export class MatterChangeBus {
  private readonly subject = new Subject<MatterChange>();
  private readonly eventSubject = new Subject<MatterDeviceEvent>();
  private readonly externalSubject = new Subject<MatterExternalChange>();
  private readonly healthSubject = new Subject<MatterHealthChange>();
  private readonly departing = new Map<string, number>();

  readonly changes: Observable<MatterChange> = this.subject.asObservable();
  /** Deduplicated device events, live and recovered alike; `observation` tells them apart. */
  readonly deviceEvents: Observable<MatterDeviceEvent> = this.eventSubject.asObservable();
  readonly externalChanges: Observable<MatterExternalChange> = this.externalSubject.asObservable();
  readonly healthChanges: Observable<MatterHealthChange> = this.healthSubject.asObservable();

  /** A node or endpoint was created, updated, changed lifecycle state or reachability. */
  inventoryChanged(): void {
    this.subject.next({ kind: 'inventory' });
  }

  /** State entries of these endpoints (by endpoint UUID) changed. */
  stateChanged(endpointRefs: Iterable<string>): void {
    for (const endpointRef of new Set(endpointRefs)) this.subject.next({ kind: 'state', endpointRef });
  }

  healthChanged(change: MatterHealthChange): void {
    this.healthSubject.next(change);
    this.subject.next({ kind: 'health', nodeRef: change.nodeRef });
  }

  /**
   * Attraccess is removing this node from its fabric: the device leaving and dropping offline are the removal itself,
   * not news for its history. Returns the release, called once the removal was recorded (or failed).
   */
  expectDeparture(nodeRef: string): () => void {
    this.departing.set(nodeRef, (this.departing.get(nodeRef) ?? 0) + 1);
    let released = false;
    return () => {
      if (released) return;
      released = true;
      const left = (this.departing.get(nodeRef) ?? 1) - 1;
      if (left > 0) this.departing.set(nodeRef, left);
      else this.departing.delete(nodeRef);
    };
  }

  /** Whether Attraccess is removing this node right now. */
  isDeparting(nodeRef: string): boolean {
    return this.departing.has(nodeRef);
  }

  /** New Actuation History entries of these nodes were recorded. */
  historyChanged(nodeRefs: Iterable<string>): void {
    for (const nodeRef of new Set(nodeRefs)) this.subject.next({ kind: 'history', nodeRef });
  }

  deviceEvent(event: MatterDeviceEvent): void {
    this.eventSubject.next(event);
  }

  externalChange(change: MatterExternalChange): void {
    this.externalSubject.next(change);
  }
}
