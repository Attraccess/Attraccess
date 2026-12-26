// The devices somebody looks at on a page. A request observes them for a moment; the page asks again while it is open,
// which keeps them observed, so providers that fetch values do it only for open pages.
import {
  unavailableReading,
  type DeviceReading,
  type DeviceState,
  type DeviceStateRef,
} from '@attraccess/plugins-backend-sdk';
import { Injectable, type OnModuleDestroy } from '@nestjs/common';
import { DeviceWatchService } from '../device-watch.service';
import type { DeviceModel } from '../model/device-model';
import type { DeviceRef } from '../model/node-config';

/** A page has to ask again within this time. */
export const VIEW_LEASE_MS = 30_000;
/** How long the first request waits for what the providers say at once. */
const FIRST_LOOK_MS = 1_500;
/** How long it waits for the rest once every device said something: some values may never be reported. */
const REST_MS = 500;

export type View = DeviceRef & { focus: readonly DeviceStateRef[] | 'all' };
type Lease = { release: () => void; timer: NodeJS.Timeout };

const answered = (model: DeviceModel | null) => model === null || model.known || model.interruption !== null;
/** Every value of the device was reported. An HTTP or MQTT one asks for each of its requests on its own. */
const complete = (model: DeviceModel | null) =>
  model === null ||
  model.interruption !== null ||
  (model.description?.parts ?? []).every(({ key, states }) =>
    states.every((state) => model.reading(key, state.key)?.reason !== 'not_reported'),
  );

@Injectable()
export class DeviceViewService implements OnModuleDestroy {
  private readonly leases = new Map<string, Lease>();

  constructor(private readonly devices: DeviceWatchService) {}

  onModuleDestroy(): void {
    for (const key of [...this.leases.keys()]) this.end(key);
  }

  /** How many observations pages hold now. */
  get open(): number {
    return this.leases.size;
  }

  /** Observes the devices for the next moment. Waits shortly for those nobody looked at before. */
  async look(views: readonly View[]): Promise<void> {
    const fresh = views.filter((view) => this.renew(view));
    const deadline = Date.now() + FIRST_LOOK_MS;
    await this.until(this.allSaid(fresh, answered), FIRST_LOOK_MS);
    await this.until(this.allSaid(fresh, complete), Math.min(REST_MS, deadline - Date.now()));
  }

  /**
   * Whether every device said something. Asked on every update of any device, so it goes on where it stopped: a device
   * that said it once is not looked at again.
   */
  private allSaid(views: readonly View[], said: (model: DeviceModel | null) => boolean): () => boolean {
    let next = 0;
    return () => {
      while (next < views.length && said(this.devices.model(views[next].provider, views[next].deviceId))) next += 1;
      return next === views.length;
    };
  }

  /** Observes the devices for the next moment, as `look` does, without waiting for anything they say. */
  keep(views: readonly View[]): void {
    for (const view of views) this.renew(view);
  }

  private async until(isOver: () => boolean, limitMs: number): Promise<void> {
    if (isOver() || limitMs <= 0) return;
    await new Promise<void>((resolve) => {
      const finish = () => {
        clearTimeout(timer);
        stop();
        resolve();
      };
      const timer = setTimeout(finish, limitMs);
      const stop = this.devices.onUpdate(() => {
        if (isOver()) finish();
      });
    });
  }

  /** The value as far as it is known; a device that did not say anything yet has not reported it. */
  reading({ provider, deviceId }: DeviceRef, part: string, state: DeviceState): DeviceReading {
    return (
      this.devices.model(provider, deviceId)?.reading(part, state.key) ??
      unavailableReading('not_reported', null, { unit: state.unit ?? null })
    );
  }

  /** Returns whether the device was not being looked at before. */
  private renew({ provider, deviceId, focus }: View): boolean {
    const key = JSON.stringify([provider, deviceId, focus]);
    const held = this.leases.get(key);
    if (held) clearTimeout(held.timer);
    const timer = setTimeout(() => this.end(key), VIEW_LEASE_MS);
    timer.unref?.();
    // Every page says how the device is, whatever else it shows.
    const release = held?.release ?? this.devices.watch(provider, deviceId, focus, { health: true });
    this.leases.set(key, { release, timer });
    return !held;
  }

  private end(key: string): void {
    const lease = this.leases.get(key);
    if (!lease) return;
    this.leases.delete(key);
    clearTimeout(lease.timer);
    lease.release();
  }
}
