// How each Shelly was found the last time Attraccess talked to it, whoever did. Kept in memory only: after a start
// nobody knows until the first contact.
import type { DeviceHealth } from '@attraccess/plugins-backend-sdk';
import { Injectable } from '@nestjs/common';

const UNKNOWN: DeviceHealth = { state: 'unknown', reason: null, since: null };

@Injectable()
export class ShellyHealthBook {
  private readonly entries = new Map<string, DeviceHealth>();
  private readonly listeners = new Set<() => void>();

  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  of(hardwareId: string): DeviceHealth {
    return this.entries.get(hardwareId) ?? UNKNOWN;
  }

  /** Returns whether that is news. */
  set(hardwareId: string, state: DeviceHealth['state'], reason: string | null = null): boolean {
    const before = this.of(hardwareId);
    if (before.state === state && before.reason === reason) return false;
    this.entries.set(hardwareId, { state, reason, since: new Date().toISOString() });
    for (const listener of [...this.listeners]) listener();
    return true;
  }
}
