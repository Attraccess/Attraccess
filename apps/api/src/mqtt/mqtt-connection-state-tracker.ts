import { NOT_IN_USE, type MqttConnectionState, type MqttConnectionStateName } from './mqtt-connection-state';

/** Closes without a connect in between after which a reconnecting connection counts as failing. */
export const CLOSES_BEFORE_ERROR = 3;
/** How long a connection may keep closing without a connect before it counts as failing. */
export const CLOSING_ERROR_AFTER_MS = 10_000;
export const KEEPS_CLOSING_MESSAGE = 'The broker keeps closing the connection without accepting it';

/**
 * What each server's shared connection on this instance last did (ATT-530). Set from the client's events; a server
 * without an entry has no attempt going.
 */
export class MqttConnectionStateTracker {
  private readonly states = new Map<number, MqttConnectionState>();
  /** Closes since the last connect, and when the first of them came. */
  private readonly closes = new Map<number, { count: number; firstAt: number }>();

  /** An attempt began. */
  connecting(serverId: number): void {
    this.set(serverId, 'connecting', null);
  }

  connected(serverId: number): void {
    this.closes.delete(serverId);
    this.set(serverId, 'connected', null);
  }

  /**
   * mqtt.js also reports errors that leave the connection up (a refused publish): those do not make the connection
   * failing, so a later clean close is not shown with the old error.
   */
  error(serverId: number, message: string, stillConnected = false): void {
    if (stillConnected) return;
    this.set(serverId, 'error', message);
  }

  /** The first attempt took too long; an error it already had stays the answer. */
  timedOut(serverId: number, message: string): void {
    if (this.states.get(serverId)?.state !== 'error') this.error(serverId, message);
  }

  /**
   * The connection closed and reconnects. An error that came with it stays the answer until a connect. A broker that
   * closes every attempt without a CONNACK or an error (no event says why) counts as failing after a few closes.
   */
  closed(serverId: number): void {
    const now = Date.now();
    const closes = this.closes.get(serverId) ?? { count: 0, firstAt: now };
    closes.count++;
    this.closes.set(serverId, closes);
    if (this.states.get(serverId)?.state === 'error') return;
    if (closes.count >= CLOSES_BEFORE_ERROR || now - closes.firstAt >= CLOSING_ERROR_AFTER_MS) {
      this.error(serverId, KEEPS_CLOSING_MESSAGE);
    } else {
      this.connecting(serverId);
    }
  }

  /** The connection was dropped on purpose: whatever comes next starts over. */
  forget(serverId: number): void {
    this.states.delete(serverId);
    this.closes.delete(serverId);
  }

  /** The state to show: only a connection in use has one; `connected` is what the client says right now. */
  stateOf(serverId: number, inUse: boolean, connected: boolean): MqttConnectionState {
    if (!inUse) return { ...NOT_IN_USE };
    const tracked = this.states.get(serverId);
    if (!tracked) {
      return { state: connected ? 'connected' : 'connecting', since: new Date().toISOString(), lastError: null };
    }
    // A connect that broke without an event yet is not "connected" any more.
    if (tracked.state === 'connected' && !connected) {
      return { state: 'connecting', since: tracked.since, lastError: null };
    }
    // mqtt.js also reports errors that leave the connection up (a refused publish): it is still connected.
    if (tracked.state === 'error' && connected) {
      return { state: 'connected', since: tracked.since, lastError: null };
    }
    return { ...tracked };
  }

  private set(serverId: number, state: MqttConnectionStateName, lastError: string | null): void {
    const previous = this.states.get(serverId);
    // A new message in the same state keeps the time the state began.
    const since = previous?.state === state ? previous.since : new Date().toISOString();
    this.states.set(serverId, { state, since, lastError });
  }
}
