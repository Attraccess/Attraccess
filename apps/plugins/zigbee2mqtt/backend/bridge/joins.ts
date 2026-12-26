// Who joined the network lately, from `bridge/event`.
import { record, text, type Json } from '../z2m/json';
import { ieeeOf } from '../z2m/messages';
import type { Join, JoinStatus } from './model';

const KEPT_MS = 60 * 60 * 1000;
/** More than any network has; an MQTT client that makes up addresses must not fill the memory. */
export const MAX_JOINS = 500;

function statusOf(type: unknown, status: unknown): JoinStatus | null {
  if (type === 'device_joined') return 'joined';
  if (type !== 'device_interview') return null;
  if (status === 'successful') return 'ready';
  return status === 'failed' ? 'failed' : 'interviewing';
}

export class Joins {
  private readonly joins = new Map<string, Join>();

  all(): Join[] {
    return [...this.joins.values()];
  }

  /** When a device last joined, in milliseconds since 1970; 0 when it did not. */
  at(ieee: string): number {
    return this.joins.get(ieee)?.at ?? 0;
  }

  /** What an event says about a device that joins; null when it is about something else. */
  receive(event: Json | null, isListed: (ieee: string) => boolean): Join | null {
    const data = record(event?.['data']);
    const ieee = ieeeOf(data?.['ieee_address']);
    const status = statusOf(event?.['type'], data?.['status']);
    if (!data || !ieee || !status) return null;
    const known = this.joins.get(ieee);
    const again = status === 'joined';
    const join: Join = {
      ieee,
      name: text(data['friendly_name']) ?? ieee,
      // Zigbee2MQTT does not interview again what it has read or is reading: a plain join does not take that back.
      status: again && known && keepsStatus(known, isListed) ? known.status : status,
      // Every join counts from now; the interview events that follow belong to it.
      at: known && !again ? known.at : Date.now(),
    };
    // One that joins goes last, so that the one that joined longest ago is always the first.
    if (again) this.joins.delete(ieee);
    if (!this.joins.has(ieee)) this.makeRoom();
    this.joins.set(ieee, join);
    return join;
  }

  private makeRoom(): void {
    for (const [key, join] of this.joins) if (Date.now() - join.at > KEPT_MS) this.joins.delete(key);
    for (const key of this.joins.keys()) {
      if (this.joins.size < MAX_JOINS) return;
      this.joins.delete(key);
    }
  }
}

/** A failed interview and one of a device that was removed since start over. */
function keepsStatus({ ieee, status }: Join, isListed: (ieee: string) => boolean): boolean {
  return status === 'ready' ? isListed(ieee) : status !== 'failed';
}
