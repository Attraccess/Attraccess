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

export const UNKNOWN_HEALTH: DeviceHealth = { state: 'unknown', reason: null, since: null };

const keyOf = (part: string, state: string) => JSON.stringify([part, state]);

export const partOf = (device: DeviceDescription | null, part: string): DevicePart | null =>
  device?.parts.find((candidate) => candidate.key === part) ?? null;

export const stateOf = (device: DeviceDescription | null, part: string, state: string): DeviceState | null =>
  partOf(device, part)?.states.find((candidate) => candidate.key === state) ?? null;

export class DeviceModel {
  private readonly values = new Map<string, DeviceReading>();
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
    this.apply(readings);
  }

  describe(device: DeviceDescription | null): void {
    this.gone = device === null;
    this.known = true;
    if (device) this.description = device;
    else this.verified = false;
  }

  apply(readings: readonly DeviceStateReading[]): void {
    for (const { part, state, reading } of readings) this.values.set(keyOf(part, state), reading);
  }

  interrupt(reason: string): void {
    this.interruption = reason;
    this.verified = false;
  }

  /** The value now; null when the device, its part or the state no longer exists. */
  reading(part: string, state: string): DeviceReading | null {
    const definition = this.gone ? null : stateOf(this.description, part, state);
    if (!definition) return null;
    const unit = definition.unit ?? null;
    const held = this.values.get(keyOf(part, state)) ?? null;
    if (this.interruption) return { ...unavailableReading(this.interruption, held), unit: held?.unit ?? unit };
    if (!held) return unavailableReading('not_reported', null, { unit });
    return held.unit === null ? { ...held, unit } : held;
  }
}
