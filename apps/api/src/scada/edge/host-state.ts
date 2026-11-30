import { hostStateTopic, legacyHostStateTopic } from '../sparkplug/sparkplug-topics';

/**
 * Follows the primary host's STATE: Sparkplug 3.0 JSON, and the 2.2 `ONLINE`/`OFFLINE` text. Once a 3.0 message was
 * seen the 2.2 topic is ignored, so a retained leftover there cannot contradict it.
 */
export class PrimaryHostState {
  private spoke30 = false;
  private onlineSince = 0;

  constructor(private readonly hostId: string) {}

  get topics(): string[] {
    return [hostStateTopic(this.hostId), legacyHostStateTopic(this.hostId)];
  }

  /** Whether the host is online after this message; null when the message says nothing new. */
  read(topic: string, payload: Buffer): boolean | null {
    if (topic === legacyHostStateTopic(this.hostId)) {
      const state = payload.toString('utf8').trim().toUpperCase();
      return this.spoke30 || (state !== 'ONLINE' && state !== 'OFFLINE') ? null : state === 'ONLINE';
    }
    if (topic !== hostStateTopic(this.hostId)) return null;
    let message: { online?: unknown; timestamp?: unknown };
    try {
      message = JSON.parse(payload.toString('utf8'));
    } catch {
      return null;
    }
    if (typeof message?.online !== 'boolean') return null;
    this.spoke30 = true;
    const timestamp = typeof message.timestamp === 'number' ? message.timestamp : 0;
    if (message.online) {
      this.onlineSince = Math.max(this.onlineSince, timestamp);
      return true;
    }
    // The death of an earlier host session must not take the newer one offline.
    return timestamp > 0 && timestamp < this.onlineSince ? null : false;
  }
}
