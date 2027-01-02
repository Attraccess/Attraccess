// One observed device: what Zigbee2MQTT says about it, as the device nodes expect to hear it.
import type {
  DeviceObservation,
  DeviceObserver,
  DeviceStateReading,
  DeviceValue,
} from '@attraccess/plugins-backend-sdk';
import type { BridgesService, Located } from '../bridge/bridges.service';
import type { BridgeConnection } from '../bridge/connection';
import { entryOf } from '../bridge/inventory';
import type { BridgeChange } from '../bridge/model';
import type { Reason } from '../reasons';
import {
  currentReading,
  describeLocated,
  healthOf,
  linkReason,
  nameOfLocated,
  readingOf,
  readingsOf,
} from './describe';
import { modelOf } from './models';

const BATTERY = ['battery', 'battery_low'];

export class Zigbee2MqttObservation implements DeviceObservation {
  private located: Located | null = null;
  private readonly stop: () => void;
  private released = false;
  private heard = false;
  private gone = false;
  private described = '';
  private health = '';
  private settled: NodeJS.Timeout | null = null;
  private readonly values = new Map<string, DeviceValue | null>();

  constructor(
    private readonly deviceId: string,
    private readonly observer: DeviceObserver,
    private readonly bridges: BridgesService,
  ) {
    this.stop = bridges.on((change, source) => this.changed(change, source));
    // Not within `observe`: the caller has not got the observation yet.
    queueMicrotask(() => this.look());
  }

  release(): void {
    this.released = true;
    if (this.settled) clearTimeout(this.settled);
    this.stop();
  }

  private find(): Located | null | undefined {
    try {
      return this.bridges.locate(this.deviceId);
    } catch {
      return undefined;
    }
  }

  private describe(located: Located) {
    return describeLocated(located, { pictures: this.bridges.pictures });
  }

  private look(): void {
    if (this.released) return;
    const located = this.find();
    // Nobody can say: not yet, or not any more.
    if (located === undefined) return this.lost();
    if (located === null) {
      this.located = null;
      this.heard = false;
      if (!this.gone) this.observer.device(null);
      this.gone = true;
      return;
    }
    this.gone = false;
    this.located = located;
    if (!this.heard) return this.snapshot(located);
    this.redescribe(located);
    this.reread(located);
  }

  /** What was heard is not current once no connection lists the device and one of them cannot say. */
  private lost(): void {
    this.located = null;
    if (!this.heard) return;
    this.interrupted('provider_unavailable' satisfies Reason);
  }

  private interrupted(reason: string): void {
    this.heard = false;
    this.values.clear();
    this.observer.interrupted(reason);
  }

  /** A new list, `bridge/info` or the availability can change what a value is, such as when it does not count any more. */
  private reread(located: Located): void {
    const changed = readingsOf(located).filter(
      ({ part, state, reading }) => this.values.get(`${part}/${state}`) !== reading.value,
    );
    if (!changed.length) return;
    this.remember(changed);
    this.observer.readings(changed, { live: false });
  }

  private snapshot(located: Located): void {
    const description = this.describe(located);
    this.described = JSON.stringify({ ...description, health: null });
    this.health = JSON.stringify(description.health);
    const readings = readingsOf(located);
    this.remember(readings);
    const settling = located.connection.settlingUntil - Date.now();
    this.heard = true;
    this.observer.snapshot(description, readings, settling > 0 ? { settling: true } : undefined);
    if (settling > 0) {
      if (this.settled) clearTimeout(this.settled);
      this.settled = setTimeout(() => this.observer.settled(), settling);
      this.settled.unref?.();
    }
  }

  private redescribe(located: Located): void {
    const description = this.describe(located);
    const next = JSON.stringify({ ...description, health: null });
    if (next !== this.described) {
      this.described = next;
      this.observer.device(description);
    }
    this.tellHealth(located);
  }

  private tellHealth(located: Located): void {
    const health = healthOf(located);
    const next = JSON.stringify(health);
    if (next === this.health) return;
    this.health = next;
    this.observer.health(health);
  }

  private remember(readings: readonly DeviceStateReading[]): void {
    for (const { part, state, reading } of readings) this.values.set(`${part}/${state}`, reading.value);
  }

  private changed(change: BridgeChange | { kind: 'bridges' }, source?: BridgeConnection): void {
    if (this.released) return;
    if (change.kind === 'bridges') return this.look();
    if (change.kind === 'inventory') return this.isSettledElsewhere(source) ? undefined : this.look();
    const { located } = this;
    if (!located) {
      if (change.kind === 'link') this.look();
      return;
    }
    if (change.kind === 'link') return this.linkChanged(located.connection);
    // Another installation may have a device of the same name.
    if (source !== located.connection) {
      if (change.kind === 'state') this.heardElsewhere(change, source);
      return;
    }
    if (change.kind === 'availability' && change.name === nameOfLocated(located)) {
      this.tellHealth(located);
      this.reread(located);
    }
    if (change.kind === 'state' && change.name === nameOfLocated(located)) this.stateChanged(located, change);
  }

  /** The list of another installation says nothing about a device that is listed, and heard, where it was found. */
  private isSettledElsewhere(source?: BridgeConnection): boolean {
    const connection = this.located?.connection;
    if (!connection || source === connection) return false;
    return connection.online && entryOf(connection.inventory, this.deviceId) !== undefined;
  }

  /** The device moved to another installation: it is where it speaks now, and what it says there is news. */
  private heardElsewhere(change: Extract<BridgeChange, { kind: 'state' }>, source?: BridgeConnection): void {
    const located = this.find();
    if (!located || located.connection !== source || nameOfLocated(located) !== change.name) return;
    if (!this.heard) return this.look();
    this.located = located;
    this.redescribe(located);
    this.stateChanged(located, change);
    this.reread(located);
  }

  private linkChanged(connection: BridgeConnection): void {
    const located = this.find();
    if (!located || located.connection !== connection) return this.look();
    this.located = located;
    if (connection.online) {
      if (this.heard) return this.tellHealth(located);
      return this.snapshot(located);
    }
    this.tellHealth(located);
    if (this.heard) this.interrupted(healthOf(located).reason ?? linkReason(connection));
  }

  private stateChanged(located: Located, change: Extract<BridgeChange, { kind: 'state' }>): void {
    if (!this.heard) return;
    const { connection } = located;
    const model = modelOf(located);
    const live = !change.retained && Date.now() >= connection.settlingUntil;
    const readings: DeviceStateReading[] = [];
    for (const binding of model.states) {
      if (!Object.hasOwn(change.values, binding.property)) continue;
      // Who reports is there, also before Zigbee2MQTT says so.
      const reading = change.retained ? currentReading(binding, located) : readingOf(binding, connection, change.name);
      const key = `${binding.part}/${binding.state.key}`;
      if (this.values.get(key) === reading.value) continue;
      this.values.set(key, reading.value);
      readings.push({ part: binding.part, state: binding.state.key, reading });
    }
    if (readings.length) this.observer.readings(readings, { live });
    // Cached values hold no action; one that was kept by the broker is not news.
    if (!change.retained) {
      for (const { part, event, property } of model.events) {
        const action = change.values[property];
        if (typeof action !== 'string' || !action) continue;
        this.observer.event({
          part,
          event: event.key,
          data: { action: action.slice(0, 100) },
          observedAt: new Date().toISOString(),
        });
      }
    }
    // The battery warning is part of the description.
    if (BATTERY.some((key) => Object.hasOwn(change.values, key))) this.redescribe(located);
  }
}
