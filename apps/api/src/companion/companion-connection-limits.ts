import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { IncomingMessage } from 'http';
import type { WebSocket } from 'ws';
import { HandshakeRefusedError } from '../attractap/security/handshake-limiter';
import { FixedWindowCounterStore, WindowCounterEntry } from '../common/rate-limiting/fixed-window-counter';
import type { FixedWindowLimit } from '../common/rate-limiting/keyed-fixed-window-limiter';
import type { AppConfigType } from '../config/app.config';
import { addressBucket, resolveClientAddress } from '../device-enrollment/client-address';

export const COMPANION_MAX_FRAME_BYTES = 16 * 1024;
/** The app sends whole messages. `ws` keeps an object per piece, so many tiny ones would use far more memory. */
export const COMPANION_MAX_FRAGMENTS = 16;
export const COMPANION_MAX_BUFFERED_CHUNKS = 256;
export const COMPANION_MAX_UNAUTHENTICATED_PER_ADDRESS = 50;
export const COMPANION_MAX_UNAUTHENTICATED_TOTAL = 500;
export const COMPANION_SIGN_IN_TIMEOUT_MS = 30_000;
export const COMPANION_MESSAGES = { limit: 120, windowMs: 10_000 };
export const COMPANION_REGISTRATIONS_PER_ADDRESS = { limit: 20, windowMs: 10 * 60_000 };
export const COMPANION_REGISTRATIONS_TOTAL = { limit: 60, windowMs: 60 * 60_000 };
export const COMPANION_MAX_ACTIVE_BCRYPT = 2;
/** Above the unauthenticated socket cap, so that a sign-in waits instead of being refused. */
export const COMPANION_MAX_WAITING_BCRYPT = 1000;

const MAX_ADDRESS_ENTRIES = 10_000;
const TOTAL = 'total';
const WARNING_INTERVAL_MS = 60_000;

const PROXY_HINT = 'If the PCs are behind a reverse proxy, set TRUST_PROXY.';

const CLOSE_POLICY_VIOLATION = 1008;
const CLOSE_SERVER_ERROR = 1011;
const CLOSE_TRY_AGAIN_LATER = 1013;

type Store = FixedWindowCounterStore<string, WindowCounterEntry>;

/** Monotonic, so that setting the system clock neither shortens nor extends a limit. */
const now = () => performance.now();

/**
 * What one companion socket may do: how long it may stay without signing in, how many messages it may send, and one
 * registration, one answered sign-in and one attempt at a time. Created by CompanionConnectionLimits.
 */
export class CompanionConnection {
  /** A sign-in was accepted or refused: the next ones on this connection are ignored. */
  public signInAnswered = false;
  /** Why the server closed the connection. */
  public closeReason?: string;
  private registrationUsed = false;
  private busy = false;
  private settled = false;
  private slotHeld = true;
  private timerHolds = 0;
  private remainingMs = COMPANION_SIGN_IN_TIMEOUT_MS;
  private timer: { handle: NodeJS.Timeout; startedAt: number } | null = null;
  private messages: WindowCounterEntry = { count: 0, firstAt: now() };
  private readonly ending = new AbortController();

  public constructor(
    private readonly socket: Pick<WebSocket, 'close' | 'on'>,
    private readonly releaseSlot: () => void,
    private readonly admitRegistration: () => (() => void) | null,
  ) {
    socket.on('message', () => this.countMessage());
    this.resumeSignInTimer();
  }

  /**
   * Runs one sign-in or registration; another one that arrives meanwhile is ignored. The time to sign in does not run
   * while the server works on it. `signal` aborts when the socket ends.
   */
  public async attempt(work: (signal: AbortSignal) => Promise<void>): Promise<void> {
    const { signal } = this.ending;
    if (this.busy || signal.aborted) return;
    this.busy = true;
    const resumeTimer = this.holdSignInTimer();
    try {
      await work(signal);
    } catch (error) {
      if (signal.aborted) return;
      if (!(error instanceof HandshakeRefusedError)) {
        // The app cannot try again here and no time limit ends the connection, so let it connect again.
        if (this.signInAnswered || this.settled) this.close(CLOSE_SERVER_ERROR, 'Server error');
        throw error;
      }
      this.close(CLOSE_TRY_AGAIN_LATER, 'Server busy');
    } finally {
      this.busy = false;
      resumeTimer();
    }
  }

  /** Takes this connection's only registration. Returns how to give back the shared budget, or null when refused. */
  public reserveRegistration(): (() => void) | null {
    if (this.registrationUsed) return null;
    this.registrationUsed = true;
    return this.admitRegistration();
  }

  /** The socket belongs to a PC now: it no longer counts as unauthenticated and has no time limit. */
  public signedIn(): void {
    this.settle();
  }

  public closed(): void {
    this.ending.abort();
    this.settle();
  }

  /** Stops the time to sign in until the returned function is called. Several holds may overlap. */
  public holdSignInTimer(): () => void {
    this.timerHolds += 1;
    this.pauseSignInTimer();
    let held = true;
    return () => {
      if (!held) return;
      held = false;
      this.timerHolds -= 1;
      this.resumeSignInTimer();
    };
  }

  private pauseSignInTimer(): void {
    if (!this.timer) return;
    clearTimeout(this.timer.handle);
    this.remainingMs -= now() - this.timer.startedAt;
    this.timer = null;
  }

  private resumeSignInTimer(): void {
    if (this.timer || this.timerHolds > 0 || this.settled || this.ending.signal.aborted) return;
    const handle = setTimeout(
      () => this.close(CLOSE_POLICY_VIOLATION, 'Sign-in timeout'),
      Math.max(0, this.remainingMs),
    );
    handle.unref();
    this.timer = { handle, startedAt: now() };
  }

  private countMessage(): void {
    if (this.ending.signal.aborted) return;
    if (now() - this.messages.firstAt >= COMPANION_MESSAGES.windowMs) this.messages = { count: 0, firstAt: now() };
    this.messages.count += 1;
    if (this.messages.count > COMPANION_MESSAGES.limit) this.close(CLOSE_POLICY_VIOLATION, 'Too many messages');
  }

  /** The slot stays taken until the socket has really closed. */
  private close(code: number, reason: string): void {
    this.pauseSignInTimer();
    this.ending.abort();
    this.closeReason = reason;
    this.socket.close(code, reason);
  }

  private settle(): void {
    this.pauseSignInTimer();
    this.settled = true;
    if (!this.slotHeld) return;
    this.slotHeld = false;
    this.releaseSlot();
  }
}

/**
 * Limits for companion sockets, apart from the readers' limits. They are kept in memory: with several API processes,
 * each one has its own. Signed-in sockets are not limited in number.
 */
@Injectable()
export class CompanionConnectionLimits {
  private readonly logger = new Logger(CompanionConnectionLimits.name);
  /** Address bucket -> open sockets that have not signed in. */
  private readonly unauthenticated = new Map<string, number>();
  private unauthenticatedTotal = 0;
  private readonly addressRegistrations: Store = new FixedWindowCounterStore(MAX_ADDRESS_ENTRIES);
  private readonly totalRegistrations: Store = new FixedWindowCounterStore(1);
  /** Warning -> when it was last logged. */
  private readonly warnedAt = new Map<string, number>();

  public constructor(private readonly config: ConfigService) {}

  public get unauthenticatedCount(): number {
    return this.unauthenticatedTotal;
  }

  public get trackedAddresses(): number {
    return this.unauthenticated.size + this.addressRegistrations.size;
  }

  /**
   * The HTTP status that refuses a connection before the upgrade, or null to accept it. Apps wait longer between
   * tries only when they are refused here. Synchronous, so that parallel requests cannot pass a limit together.
   */
  public refusal(request: IncomingMessage): 403 | 503 | null {
    const bucket = this.bucketOf(request);
    // Only browsers send it. The app does not.
    if (request.headers.origin !== undefined) {
      this.warn('origin', `Refused a companion connection from ${bucket}: it has an Origin header, like a browser`);
      return 403;
    }
    if ((this.unauthenticated.get(bucket) ?? 0) >= COMPANION_MAX_UNAUTHENTICATED_PER_ADDRESS) {
      this.warn(
        'address',
        `Refused a companion connection from ${bucket}: ${COMPANION_MAX_UNAUTHENTICATED_PER_ADDRESS} connections from this address have not signed in yet. ${PROXY_HINT}`,
      );
      return 503;
    }
    if (this.unauthenticatedTotal >= COMPANION_MAX_UNAUTHENTICATED_TOTAL) {
      this.warn(
        'total',
        `Refused a companion connection from ${bucket}: ${COMPANION_MAX_UNAUTHENTICATED_TOTAL} connections have not signed in yet`,
      );
      return 503;
    }
    return null;
  }

  /** Call it before any other message listener is added: the messages after the limit are then not handled. */
  public open(socket: Pick<WebSocket, 'close' | 'on'>, request: IncomingMessage): CompanionConnection {
    const bucket = this.bucketOf(request);
    this.unauthenticated.set(bucket, (this.unauthenticated.get(bucket) ?? 0) + 1);
    this.unauthenticatedTotal += 1;
    return new CompanionConnection(
      socket,
      () => this.releaseSlot(bucket),
      () => this.admitRegistration(bucket),
    );
  }

  private bucketOf(request: IncomingMessage): string {
    return addressBucket(resolveClientAddress(request, this.config.get<AppConfigType>('app')?.TRUST_PROXY));
  }

  /** Refused apps try again and again: each kind of warning is logged at most once a minute. */
  private warn(kind: string, message: string): void {
    const last = this.warnedAt.get(kind);
    if (last !== undefined && now() - last < WARNING_INTERVAL_MS) return;
    this.warnedAt.set(kind, now());
    this.logger.warn(message);
  }

  private releaseSlot(bucket: string): void {
    this.unauthenticatedTotal -= 1;
    const left = (this.unauthenticated.get(bucket) ?? 0) - 1;
    if (left > 0) this.unauthenticated.set(bucket, left);
    else this.unauthenticated.delete(bucket);
  }

  /** Counts a registration only when both budgets have room. Returns how to give it back. */
  private admitRegistration(bucket: string): (() => void) | null {
    const budgets = [
      {
        store: this.totalRegistrations,
        key: TOTAL,
        policy: COMPANION_REGISTRATIONS_TOTAL,
        reason: `${COMPANION_REGISTRATIONS_TOTAL.limit} registered within an hour`,
      },
      {
        store: this.addressRegistrations,
        key: bucket,
        policy: COMPANION_REGISTRATIONS_PER_ADDRESS,
        reason: `${COMPANION_REGISTRATIONS_PER_ADDRESS.limit} registered from this address within 10 minutes. ${PROXY_HINT}`,
      },
    ];
    const used = budgets.find(({ store, key, policy }) => !hasRoom(store, key, policy));
    if (used) {
      this.warn(used.reason, `A new companion from ${bucket} has to wait: ${used.reason}`);
      return null;
    }
    const giveBacks = budgets.map(({ store, key }) => count(store, key));
    return () => giveBacks.forEach((giveBack) => giveBack());
  }
}

function hasRoom(store: Store, key: string, { limit, windowMs }: FixedWindowLimit): boolean {
  store.evict((entry) => now() - entry.firstAt >= windowMs);
  return (store.get(key)?.count ?? 0) < limit;
}

function count(store: Store, key: string): () => void {
  const entry = store.get(key) ?? { count: 0, firstAt: now() };
  entry.count += 1;
  store.set(key, entry);
  return () => {
    entry.count -= 1;
    if (entry.count === 0 && store.get(key) === entry) store.delete(key);
  };
}
