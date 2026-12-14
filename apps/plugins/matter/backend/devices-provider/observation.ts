// Tells Attraccess what happens to one device, from the steps the watch service applies to its model.
import type {
  DeviceEventOccurrence,
  DeviceObservation,
  DeviceObserver,
  DeviceStateReading,
} from '@attraccess/plugins-backend-sdk';
import { CLUSTER, decodeLockEvent, LOCK_EVENT_DEFINITIONS, lockEventRef } from '../../shared/profiles';
import type { MatterDeviceEvent } from '../devices/change-bus';
import { attentionOf } from './attention';
import { describeDevice, healthOf } from './describe-device';
import type { CommandSeconds } from './describe-parts';
import type { DeviceModel, OfferedReading } from './device-model';
import type { DeviceUpdate, DeviceWatcher, MatterDeviceWatchService } from './device-watch.service';
import { isComputed } from './offers';

const onEndpoint = (endpointId: number, readings: readonly OfferedReading[]): DeviceStateReading[] =>
  readings.map(({ offered, reading }) => ({ part: String(endpointId), state: offered.ref, reading }));

const everyReading = (model: DeviceModel): DeviceStateReading[] =>
  model.node.endpoints.flatMap(({ endpointId }) => onEndpoint(endpointId, model.readings(endpointId)));

/**
 * Whether an event was missed: what a resumed stream delivers from before this process watched the device was, too. Null
 * for one from before the range the plugin had been watching.
 */
function missedOf({ observation, missed, event }: MatterDeviceEvent, model: DeviceModel): boolean | null {
  if (observation !== 'live') return missed || null;
  return Date.parse(event.receivedAt) < Date.parse(model.watchedSince);
}

/** A door lock event as flows get it, or null for an event they cannot start from. */
function occurrenceOf(found: MatterDeviceEvent, model: DeviceModel): DeviceEventOccurrence | null {
  const { id, event } = found;
  const missed = missedOf(found, model);
  const definition =
    event.clusterId === CLUSTER.doorLock && LOCK_EVENT_DEFINITIONS.find((entry) => entry.id === event.eventId);
  if (missed === null || !definition) return null;
  return {
    part: String(event.endpointId),
    event: lockEventRef(definition),
    id,
    data: decodeLockEvent(definition, event.data),
    observedAt: event.deviceTimestamp ?? event.receivedAt,
    ...(missed ? { missed } : {}),
  };
}

class Observer implements DeviceWatcher {
  /** The notices last told: a value that changes them changes the description. */
  private told = '';

  constructor(
    private readonly observer: DeviceObserver,
    private readonly seconds: CommandSeconds,
    /** Whether Attraccess is removing the device: its going offline is the removal itself, not news. */
    private readonly isDeparting: () => boolean,
  ) {}

  gone(): void {
    this.observer.device(null);
  }

  interrupted(reason: string): void {
    // Without Matter nobody knows how the device is; it is said anew with the next snapshot.
    this.observer.health({ state: 'unknown', reason, since: null });
    this.observer.interrupted(reason);
  }

  updated(model: DeviceModel, update: DeviceUpdate): void {
    if (update.kind === 'loaded') {
      return this.observer.snapshot(this.describe(model), everyReading(model), { settling: true });
    }
    if (update.kind === 'verified') return this.observer.settled();
    if (update.kind === 'structure') return this.observer.device(this.describe(model));
    if (this.isDeparting()) return;
    if (update.kind === 'event') {
      const occurrence = occurrenceOf(update.event, model);
      if (occurrence) this.observer.event(occurrence);
      return;
    }
    if (update.kind === 'health') {
      this.observer.health(healthOf(model));
      // A reported value that counts again only because the device is back was not seen changing.
      for (const { endpointId } of model.node.endpoints) this.split(endpointId, model.readings(endpointId), true);
    } else {
      this.changed(model, update);
    }
    this.notices(model);
  }

  private changed(model: DeviceModel, update: Extract<DeviceUpdate, { kind: 'report' | 'activity' }>): void {
    const arrival = update.kind === 'report' ? update.arrival : undefined;
    for (const { endpointId } of model.node.endpoints) {
      // As with health: a bridge that reaches a part again does not make its values a change seen happening.
      const reach = arrival !== undefined && model.decidesReach(arrival, endpointId);
      if (reach) this.split(endpointId, model.readings(endpointId, arrival), update.live);
      else if (endpointId === update.endpointId) {
        this.say(onEndpoint(endpointId, model.readings(endpointId, arrival)), update.live);
      }
    }
  }

  /** The values the plugin computes count as seen changing (when `live`), those the device reported do not. */
  private split(endpointId: number, readings: readonly OfferedReading[], live: boolean): void {
    const [computed, reported] = [true, false].map((wanted) =>
      readings.filter(({ offered }) => isComputed(offered.value) === wanted),
    );
    this.say(onEndpoint(endpointId, computed), live);
    this.say(onEndpoint(endpointId, reported), false);
  }

  private say(readings: DeviceStateReading[], live: boolean): void {
    if (readings.length > 0) this.observer.readings(readings, { live });
  }

  private describe(model: DeviceModel) {
    const description = describeDevice(model, this.seconds);
    this.told = JSON.stringify(description.attention);
    return description;
  }

  private notices(model: DeviceModel): void {
    if (JSON.stringify(attentionOf(model)) !== this.told) this.observer.device(this.describe(model));
  }
}

export function observeDevice(
  watch: Pick<MatterDeviceWatchService, 'watch'>,
  nodeId: string,
  observer: DeviceObserver,
  options: { seconds: CommandSeconds; isDeparting: (nodeId: string) => boolean },
): DeviceObservation {
  return {
    release: watch.watch(nodeId, new Observer(observer, options.seconds, () => options.isDeparting(nodeId))),
  };
}
