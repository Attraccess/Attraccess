import type { DeviceEventPayload, DeviceStatePayload, NodeHealth } from '@attraccess/matter-contract';
import { Injectable } from '@nestjs/common';
import { Subject, type Observable } from 'rxjs';
import type { HealthState } from '../../shared/devices';

/** Something the device views would now answer differently. Carries no data: readers refetch through REST. */
export type MatterChange =
  | { kind: 'inventory' }
  | { kind: 'state'; nodeId: string; endpointId: number; clusterId?: number }
  | { kind: 'health'; nodeId: string }
  | { kind: 'history'; nodeId: string };

/**
 * How the plugin learned of a device event. `live`: delivered by the subscription as it happened. `priming`: delivered
 * by a new subscription's first report. `recovered`: fetched by a recovery read after observation broke.
 */
export type EventObservation = 'live' | 'priming' | 'recovered';

/**
 * A Matter event of a device, after deduplication: each one is published once, whatever path it came by. `id` is stable
 * (fabric ID, node ID, event number) and is the idempotency key for consumers such as flows.
 */
export type MatterDeviceEvent = {
  id: string;
  observation: EventObservation;
  /**
   * Not watched as it happened, but inside the range the plugin had been watching and lost: it happened while the plugin
   * was disconnected. False for a live event and for one from before the plugin first watched the device.
   */
  missed: boolean;
  event: DeviceEventPayload;
};

/** A node's health changed. */
export type MatterHealthChange = { nodeId: string; state: HealthState };

/** The stable ID of a Matter event: unique per fabric and node, monotonic per node across device restarts. */
export const deviceEventId = (event: Pick<DeviceEventPayload, 'fabricId' | 'nodeId' | 'eventNumber'>): string =>
  `event:${event.fabricId}:${event.nodeId}:${event.eventNumber}`;

/**
 * In-process notifications to the live-update topics, and the typed device-event bus later features (flows,
 * notifications) subscribe to. `changes` carries no data, so a live-update notification can never carry more than
 * "this changed".
 */
@Injectable()
export class MatterChangeBus {
  private readonly subject = new Subject<MatterChange>();
  private readonly eventSubject = new Subject<MatterDeviceEvent>();
  private readonly healthSubject = new Subject<MatterHealthChange>();
  private readonly stateReportSubject = new Subject<DeviceStatePayload>();
  private readonly healthReportSubject = new Subject<NodeHealth>();
  private readonly reportsLostSubject = new Subject<void>();
  private readonly departing = new Map<string, number>();

  readonly changes: Observable<MatterChange> = this.subject.asObservable();
  /** Deduplicated device events, live and recovered alike; `observation` tells them apart. */
  readonly deviceEvents: Observable<MatterDeviceEvent> = this.eventSubject.asObservable();
  readonly healthChanges: Observable<MatterHealthChange> = this.healthSubject.asObservable();
  /** Every reported or read attribute value, in stream order, once the plugin's own services know it. For flows. */
  readonly stateReports: Observable<DeviceStatePayload> = this.stateReportSubject.asObservable();
  /** Every health report of a node, in stream order, whether its state changed or not. For flows. */
  readonly healthReports: Observable<NodeHealth> = this.healthReportSubject.asObservable();

  /** Reports were dropped because they arrived too fast: what was built from them has to be read again. For flows. */
  readonly reportsLost: Observable<void> = this.reportsLostSubject.asObservable();

  reportsWereLost(): void {
    this.reportsLostSubject.next();
  }

  /** The devices in the fabric changed: commissioned, removed, renamed, or the sidecar came or went. */
  inventoryChanged(): void {
    this.subject.next({ kind: 'inventory' });
  }

  /** A value of an endpoint changed; `clusterId` says of which cluster, when the caller knows it. */
  stateChanged(nodeId: string, endpointId: number, clusterId?: number): void {
    this.subject.next({ kind: 'state', nodeId, endpointId, ...(clusterId === undefined ? {} : { clusterId }) });
  }

  stateReport(payload: DeviceStatePayload): void {
    this.stateReportSubject.next(payload);
  }

  healthReport(report: NodeHealth): void {
    this.healthReportSubject.next(report);
  }

  healthChanged(change: MatterHealthChange): void {
    this.healthSubject.next(change);
    this.subject.next({ kind: 'health', nodeId: change.nodeId });
  }

  /**
   * Attraccess is removing this node from its fabric: the device leaving and dropping offline are the removal itself,
   * not news for its history. Returns the release, called once the removal was recorded (or failed).
   */
  expectDeparture(nodeId: string): () => void {
    this.departing.set(nodeId, (this.departing.get(nodeId) ?? 0) + 1);
    let released = false;
    return () => {
      if (released) return;
      released = true;
      const left = (this.departing.get(nodeId) ?? 1) - 1;
      if (left > 0) this.departing.set(nodeId, left);
      else this.departing.delete(nodeId);
    };
  }

  /** Whether Attraccess is removing this node right now. */
  isDeparting(nodeId: string): boolean {
    return this.departing.has(nodeId);
  }

  /** New history entries of these nodes (`nodeKey`) were recorded. */
  historyChanged(nodeKeys: Iterable<string>): void {
    for (const key of new Set(nodeKeys)) {
      this.subject.next({ kind: 'history', nodeId: key.slice(key.lastIndexOf(':') + 1) });
    }
  }

  deviceEvent(event: MatterDeviceEvent): void {
    this.eventSubject.next(event);
  }
}
