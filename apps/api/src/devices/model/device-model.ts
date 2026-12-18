// One watched device in memory: its description, health and last reported values, kept current by its provider.
import {
  unavailableReading,
  type DeviceDescription,
  type DeviceHealth,
  type DevicePart,
  type DeviceReading,
  type DeviceState,
  type DeviceStateReading,
} from '@attraccess/plugins-backend-sdk';
import { checkedDescription } from './description-check';

export const UNKNOWN_HEALTH: DeviceHealth = { state: 'unknown', reason: null, since: null };

const keyOf = (part: string, state: string) => JSON.stringify([part, state]);

export const partOf = (device: DeviceDescription | null, part: string): DevicePart | null =>
  device?.parts.find((candidate) => candidate.key === part) ?? null;

export const stateOf = (device: DeviceDescription | null, part: string, state: string): DeviceState | null =>
  partOf(device, part)?.states.find((candidate) => candidate.key === state) ?? null;

/** Whether a value was observed before another one, as far as both say when. */
const isOlder = (reading: DeviceReading, than: DeviceReading): boolean =>
  reading.observedAt !== null &&
  than.observedAt !== null &&
  Date.parse(reading.observedAt) < Date.parse(than.observedAt);

export class DeviceModel {
  /** What the provider reported. */
  private readonly values = new Map<string, DeviceReading>();
  /**
   * What the device answered when it was asked once, while nothing newer was reported. Nobody follows these values, so
   * they are only ever the last known ones: no trigger, wait or page may take them as the value now.
   */
  private readonly answers = new Map<string, DeviceReading>();
  description: DeviceDescription | null = null;
  health: DeviceHealth = UNKNOWN_HEALTH;
  /** The provider said the device does not exist. */
  gone = false;
  /** Something was said about the device at all. */
  known = false;
  /** Every value is what the provider holds since it last (re)connected. */
  verified = false;
  /** Why the provider does not hear the device now; null while it does. */
  interruption: string | null = null;

  constructor(
    readonly provider: string,
    readonly deviceId: string,
  ) {}

  get name(): string {
    return this.description?.name ?? this.deviceId;
  }

  replace(device: DeviceDescription, readings: readonly DeviceStateReading[], verified: boolean): void {
    this.describe(device);
    this.known = true;
    this.health = device.health;
    this.interruption = null;
    this.verified = verified;
    this.values.clear();
    // What the device answered when it was asked stays until something newer comes: the first snapshot of an
    // observation often arrives just after a Read now. Answers of states the device no longer has go.
    const described = new Set(device.parts.flatMap(({ key, states }) => states.map((state) => keyOf(key, state.key))));
    for (const key of [...this.answers.keys()]) if (!described.has(key)) this.answers.delete(key);
    this.apply(readings);
  }

  /** Throws, and takes over nothing, when the description cannot be used. */
  describe(device: DeviceDescription | null): void {
    if (device) checkedDescription(device);
    this.gone = device === null;
    this.known = true;
    if (device) this.description = device;
    else this.verified = false;
  }

  apply(readings: readonly DeviceStateReading[]): void {
    for (const { part, state, reading } of readings) {
      const key = keyOf(part, state);
      this.values.set(key, reading);
      const answer = this.answers.get(key);
      if (!answer || isOlder(reading, answer)) continue;
      // Nobody follows the state any more: that says nothing about the device.
      if (!reading.available && reading.reason === 'not_reported') continue;
      if (reading.available) this.answers.delete(key);
      else this.answers.set(key, unavailableReading(reading.reason ?? 'not_reported', answer));
    }
  }

  /** Takes over a value the device was just asked for, unless something newer is known. */
  learn({ part, state, reading }: DeviceStateReading): void {
    if (!reading.available || reading.observedAt === null) return;
    const known = this.latest(part, state);
    if (known && isOlder(reading, known)) return;
    this.answers.set(keyOf(part, state), reading);
  }

  interrupt(reason: string): void {
    this.interruption = reason;
    this.verified = false;
  }

  /** The value now, as it was reported; null when the device, its part or the state no longer exists. */
  reading(part: string, state: string): DeviceReading | null {
    return this.read(part, state, this.values);
  }

  /** The last value that is known, reported or asked for, whichever is newer. */
  latest(part: string, state: string): DeviceReading | null {
    return this.read(part, state, this.answers.has(keyOf(part, state)) ? this.answers : this.values);
  }

  private read(part: string, state: string, values: ReadonlyMap<string, DeviceReading>): DeviceReading | null {
    const definition = this.gone ? null : stateOf(this.description, part, state);
    if (!definition) return null;
    const unit = definition.unit ?? null;
    const held = values.get(keyOf(part, state)) ?? null;
    if (this.interruption) return { ...unavailableReading(this.interruption, held), unit: held?.unit ?? unit };
    if (!held) return unavailableReading('not_reported', null, { unit });
    return held.unit === null ? { ...held, unit } : held;
  }
}
