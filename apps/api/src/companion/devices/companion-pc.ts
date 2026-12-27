// What is known of one PC since this process started. A PC reports only what happens on it, and says nothing about
// itself when it connects: until its first report a state is unavailable, and that first report is no change.
import { IPAD_REASONS } from '@attraccess/application-models';
import {
  deviceReading,
  MAIN_DEVICE_PART,
  unavailableReading,
  type DeviceEventOccurrence,
  type DeviceHealth,
  type DeviceReading,
  type DeviceStateReading,
  type DeviceValue,
} from '@attraccess/plugins-backend-sdk';
import type { CompanionSignal } from '../companion-gateway.service';
import { isIpad } from '../ipad';
import { statesOf, type CompanionStateKey } from './companion-description';

type CompanionReport = Extract<CompanionSignal, { payload: object }>;
/** What a signal means for whoever looks at the PC, in this order. */
export type CompanionNews = { readings: CompanionReadings[]; event: DeviceEventOccurrence | null };
export type CompanionReadings = { changes: DeviceStateReading[]; live: boolean };

const UNREACHABLE = 'device_unreachable';

export class CompanionPc {
  private connectedAt: Date | null = null;
  private lostAt: Date | null = null;
  private readonly values: Record<CompanionStateKey, DeviceReading> = {
    locked: unavailableReading('not_reported'),
    in_use: unavailableReading('not_reported'),
    foreground_app: unavailableReading('not_reported'),
  };

  get connected(): boolean {
    return this.connectedAt !== null;
  }

  /**
   * `startedUp`: PCs had the time to connect again after this process started. An iPad whose app is not open is no
   * fault: that is how it is while somebody uses the iPad.
   */
  health(startedUp: boolean, platform: string | null): DeviceHealth {
    if (this.connectedAt) return { state: 'reachable', reason: null, since: this.connectedAt.toISOString() };
    if (isIpad(platform))
      return { state: 'sleeping', reason: IPAD_REASONS.appClosed, since: this.lostAt?.toISOString() ?? null };
    if (!this.lostAt && !startedUp) return { state: 'unknown', reason: 'not_connected_yet', since: null };
    return { state: 'unreachable', reason: 'not_connected', since: this.lostAt?.toISOString() ?? null };
  }

  readings(platform: string | null): DeviceStateReading[] {
    return statesOf(platform).map((state) => ({
      part: MAIN_DEVICE_PART,
      state,
      reading: this.reading(state, isIpad(platform) ? IPAD_REASONS.appClosed : UNREACHABLE),
    }));
  }

  private reading(state: CompanionStateKey, reasonWhenGone: string): DeviceReading {
    const held = this.values[state];
    return this.connected ? held : unavailableReading(reasonWhenGone, held);
  }

  take(signal: CompanionSignal): CompanionNews {
    if (signal.kind === 'connected') this.connect(signal.locked, signal.platform);
    if (signal.kind === 'disconnected') this.disconnect();
    // It was told to; a PC never confirms it.
    if (signal.kind === 'told') return { readings: [this.set('locked', signal.locked, true, 'inferred')], event: null };
    // Until now it was open how the iPad is, so the first report is no change.
    if (signal.kind === 'reported')
      return { readings: [this.set('locked', signal.locked, this.values.locked.available)], event: null };
    if (!('payload' in signal)) return { readings: [], event: null };
    return {
      readings: this.valuesOf(signal),
      event: {
        part: MAIN_DEVICE_PART,
        event: signal.kind,
        data: { ...signal.payload },
        observedAt: new Date().toISOString(),
      },
    };
  }

  /** `locked`: the stored state, which a PC takes over when it connects. An iPad says whether it did. */
  private connect(locked: boolean, platform: string | null | undefined): void {
    this.connectedAt = new Date();
    this.lostAt = null;
    if (isIpad(platform)) this.values.locked = unavailableReading('not_reported', this.values.locked);
    else this.set('locked', locked, false, 'inferred');
    for (const state of ['in_use', 'foreground_app'] as const) {
      this.values[state] = unavailableReading('not_reported', this.values[state]);
    }
  }

  private disconnect(): void {
    this.connectedAt = null;
    this.lostAt = new Date();
  }

  private valuesOf(signal: CompanionReport): CompanionReadings[] {
    if (signal.kind === 'idle') return this.idle(signal.payload.idleSeconds);
    if (signal.kind === 'active') return [this.set('in_use', true, this.values.in_use.available)];
    if (signal.kind !== 'foreground_app_changed') return [];
    return [this.set('foreground_app', signal.payload.appName, this.values.foreground_app.available)];
  }

  private idle(idleSeconds: number): CompanionReadings[] {
    if (this.values.in_use.available) return [this.set('in_use', false, true)];
    // Idle for less time than it is connected: somebody used it since, so this is a change and not a first value.
    const usedSince = this.connectedAt !== null && Date.now() - this.connectedAt.getTime() > idleSeconds * 1_000;
    if (!usedSince) return [this.set('in_use', false, false)];
    return [this.set('in_use', true, false, 'inferred'), this.set('in_use', false, true)];
  }

  private set(state: CompanionStateKey, value: DeviceValue, live: boolean, quality = 'good'): CompanionReadings {
    const reading = deviceReading(value, { observedAt: new Date().toISOString(), quality });
    this.values[state] = reading;
    return { changes: [{ part: MAIN_DEVICE_PART, state, reading }], live };
  }
}
