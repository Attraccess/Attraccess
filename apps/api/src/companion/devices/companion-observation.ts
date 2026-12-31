// One observed PC. Its name comes from the database; events that arrive before it is known follow it.
import { IPAD_REASONS } from '@attraccess/application-models';
import type { DeviceEventOccurrence, DeviceObservation, DeviceObserver } from '@attraccess/plugins-backend-sdk';
import type { CompanionSignal } from '../companion-gateway.service';
import { companionDescription, type CompanionIdentity } from './companion-description';
import { isIpad } from '../ipad';
import type { CompanionNews, CompanionPc } from './companion-pc';

const RETRY_MS = 5_000;

export interface CompanionSource {
  pc: CompanionPc;
  startedUp(): boolean;
  /** The registered PC, or null when there is none. */
  find(): Promise<CompanionIdentity | null>;
}

export class CompanionObservation implements DeviceObservation {
  private device: CompanionIdentity | null = null;
  private early: DeviceEventOccurrence[] = [];
  private retry: NodeJS.Timeout | undefined;
  /** Released, or the PC was removed: an ID is never given to another one. */
  private over = false;

  constructor(
    private readonly source: CompanionSource,
    private readonly observer: DeviceObserver,
    private readonly onRelease: () => void,
  ) {
    void this.look();
  }

  release(): void {
    this.end();
    this.onRelease();
  }

  /** Called after the PC took the signal in. */
  hear(signal: CompanionSignal, { readings, event }: CompanionNews): void {
    if (this.over) return;
    if (signal.kind === 'removed') {
      this.end();
      return this.observer.device(null);
    }
    if (!this.device) {
      // Values are part of what the first look finds.
      if (event) this.early.push(event);
      return;
    }
    if (signal.kind === 'renamed') {
      this.device = { ...this.device, name: signal.name };
      this.observer.device(this.describe(this.device));
    }
    if (signal.kind === 'described') {
      this.device = { ...this.device, canLock: signal.canLock };
      this.observer.device(this.describe(this.device));
    }
    if (signal.kind === 'connected') {
      // What it said about itself when it signed in is stored by now.
      const { platform = this.device.platform, canLock = this.device.canLock } = signal;
      this.device = { ...this.device, platform, canLock };
    }
    if (signal.kind === 'connected' || signal.kind === 'disconnected') this.snapshot(this.device);
    for (const { changes, live } of readings) this.observer.readings(changes, { live });
    if (event) this.observer.event(event);
  }

  healthChanged(): void {
    if (this.device && !this.over)
      this.observer.health(this.source.pc.health(this.source.startedUp(), this.device.platform));
  }

  private end(): void {
    this.over = true;
    clearTimeout(this.retry);
  }

  private describe(device: CompanionIdentity) {
    return companionDescription(device, this.source.pc.health(this.source.startedUp(), device.platform));
  }

  private snapshot(device: CompanionIdentity): void {
    this.observer.snapshot(this.describe(device), this.source.pc.readings(device.platform));
    if (this.source.pc.connected) return;
    this.observer.interrupted(isIpad(device.platform) ? IPAD_REASONS.appClosed : 'device_unreachable');
  }

  private async look(): Promise<void> {
    try {
      const found = await this.source.find();
      if (this.over) return;
      if (!found) return this.observer.device(null);
      const { id, name, platform, canLock } = found;
      this.device = { id, name, platform, canLock };
      this.snapshot(this.device);
      for (const event of this.early.splice(0)) this.observer.event(event);
    } catch {
      if (this.over) return;
      this.observer.interrupted('provider_unavailable');
      this.retry = setTimeout(() => void this.look(), RETRY_MS);
      this.retry.unref?.();
    }
  }
}
