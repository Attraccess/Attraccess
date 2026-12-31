import type { CompanionPinEventAnswerDto, CompanionPinEventDto } from '@attraccess/companion-ws-client';
import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs';

/**
 * What people did with the PIN, on its way to the audit log of the server. Every event is in the file before anything
 * else happens and stays there until the server confirms it, so nobody at the PC ever waits for the server. Nothing
 * about the PIN itself belongs in here.
 */

/** Written out, because the tests run without the generated types. */
export interface PinEventDetails {
  kind: 'pin_entered' | 'pin_opened' | 'pin_handed_back' | 'pin_changed' | 'set_up_again' | 'pin_quit';
  succeeded: boolean;
  wrongTries?: number;
  purpose?: 'settings' | 'override' | 'quit';
}
interface StoredEvent extends PinEventDetails {
  id: string;
  happenedAt: number;
  lost?: number;
}

interface Queue {
  /** The registration the events belong to. They never go to another server or device. */
  owner: string;
  events: StoredEvent[];
  /** Given up after the last event that is still there. */
  lost: number;
}

export const MAX_EVENTS = 500;
/** The server closes a connection that sends too much; this leaves room for everything else. */
export const SEND_PAUSE_MS = 250;
const ANSWER_TIMEOUT_MS = 10_000;
const LATER_MS = 60_000;

export class PinEvents {
  private queue: Queue | null = null;
  private online = false;
  /** The first event was sent and has no answer yet. */
  private isSent = false;
  private timer: NodeJS.Timeout | undefined;
  private emptied: (() => void)[] = [];

  constructor(
    private readonly file: () => string,
    private readonly send: (event: CompanionPinEventDto) => void,
  ) {}

  /** Before anything is recorded. Events of another registration are deleted. */
  open(owner: string): void {
    if (this.queue?.owner === owner) return;
    this.stop();
    let stored: Queue | null = null;
    try {
      stored = JSON.parse(fs.readFileSync(this.file(), 'utf8')) as Queue;
    } catch {
      // No events yet, or a file that cannot be read.
    }
    this.queue =
      stored?.owner === owner && Array.isArray(stored.events)
        ? { owner, events: stored.events, lost: stored.lost ?? 0 }
        : { owner, events: [], lost: 0 };
    if (stored && stored.owner !== owner) this.deleteFile();
  }

  /** The registration is gone, and with it what was not sent. */
  forget(): void {
    this.stop();
    this.queue = null;
    this.deleteFile();
  }

  get unsent(): number {
    return this.queue?.events.length ?? 0;
  }

  /** False on a registered PC without a connection, or whose server is too old. */
  get canSend(): boolean {
    return this.online || !this.queue;
  }

  /** Does nothing on a PC that is not registered. */
  record(details: PinEventDetails): void {
    if (!this.queue) return;
    const { events, lost } = this.queue;
    events.push({ ...details, id: randomUUID(), happenedAt: Date.now(), ...(lost > 0 && { lost }) });
    this.queue.lost = 0;
    while (events.length > MAX_EVENTS) this.giveOneUp(this.queue);
    this.save();
    if (!this.isSent && !this.timer) this.sendNext();
  }

  /** The oldest wrong PIN goes first; the event after it says that it is missing. */
  private giveOneUp(queue: Queue): void {
    const first = this.isSent ? 1 : 0;
    const wrong = queue.events.findIndex(
      ({ kind, succeeded }, i) => i >= first && kind === 'pin_entered' && !succeeded,
    );
    const index = wrong < 0 ? first : wrong;
    const [gone] = queue.events.splice(index, 1);
    const missing = 1 + (gone.lost ?? 0);
    const next = queue.events.at(index);
    if (next) next.lost = (next.lost ?? 0) + missing;
    else queue.lost += missing;
  }

  /** Signed in at a server that understands these events. */
  start(): void {
    this.online = true;
    this.isSent = false;
    this.wait(0);
  }

  stop(): void {
    this.online = false;
    this.isSent = false;
    clearTimeout(this.timer);
    this.timer = undefined;
  }

  answered({ id, status }: CompanionPinEventAnswerDto): void {
    if (!this.isSent || !this.queue || this.queue.events[0]?.id !== id) return;
    this.isSent = false;
    if (status !== 'recorded' && status !== 'ignored') return this.wait(LATER_MS);
    this.queue.events.shift();
    this.save();
    if (!this.queue.events.length) this.emptied.splice(0).forEach((resolve) => resolve());
    this.wait(SEND_PAUSE_MS);
  }

  /** Waits until everything is sent, at most this long. True when nothing is left. */
  async flush(ms: number): Promise<boolean> {
    if (this.unsent && this.online) {
      let timeout: NodeJS.Timeout | undefined;
      await Promise.race([
        new Promise<void>((resolve) => this.emptied.push(resolve)),
        new Promise<void>((resolve) => (timeout = setTimeout(resolve, ms))),
      ]);
      clearTimeout(timeout);
    }
    return this.unsent === 0;
  }

  private wait(ms: number): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = undefined;
      this.isSent = false;
      this.sendNext();
    }, ms);
  }

  private sendNext(): void {
    const event = this.queue?.events[0];
    if (!this.online || !event) return;
    this.wait(ANSWER_TIMEOUT_MS);
    this.isSent = true;
    this.send({ ...event, sentAt: Date.now() });
  }

  private save(): void {
    const temporary = `${this.file()}.tmp`;
    try {
      fs.writeFileSync(temporary, JSON.stringify(this.queue), { mode: 0o600 });
      fs.renameSync(temporary, this.file());
    } catch (error) {
      // They are still sent as long as the app runs.
      console.warn('[companion] PIN events could not be stored:', (error as NodeJS.ErrnoException).code);
    }
  }

  private deleteFile(): void {
    try {
      fs.rmSync(this.file(), { force: true });
    } catch (error) {
      console.warn('[companion] PIN events could not be deleted:', (error as NodeJS.ErrnoException).code);
    }
  }
}
