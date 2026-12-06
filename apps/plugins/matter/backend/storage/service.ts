import { STORAGE_REQUEST_TIMEOUT_MS } from '@attraccess/matter-contract';
import type { PluginContext } from '@attraccess/plugins-backend-sdk';
import { Inject, Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import type { StorageState } from '../../shared/fabric';
import { backoffDelay } from '../client/backoff';
import { isInsecureTransport } from '../client/url';
import { MatterConnectionService, STOP_GRACE_MS } from '../connection/connection.service';
import { PLUGIN_CONTEXT } from '../plugin-context';
import { StorageChannel } from './channel';
import { MatterSidecarStore } from './store';

export type { StorageState };

export type StorageStatus = { state: StorageState; since: string };

/**
 * Keeps the plugin's storage attached to the sidecar while the connection is up. Matter runs only while it is attached;
 * a stopping plugin detaches first, so the sidecar writes out what it buffers.
 */
@Injectable()
export class MatterStorageService implements OnModuleInit, OnModuleDestroy {
  private readonly store: MatterSidecarStore;
  private channel: StorageChannel | null = null;
  private retry: NodeJS.Timeout | undefined;
  private attempt = 0;
  private stopped = false;
  private detaching: Promise<void> | undefined;
  /** The channel that ended last, with whether its queue has drained. */
  private previous: { drained: Promise<void>; done: boolean } | undefined;
  /** An attach is waiting for the previous channel's queue. */
  private waiting = false;
  /** Turns the state to `failed` when the previous channel's request runs too long. */
  private slow: NodeJS.Timeout | undefined;
  private current: StorageStatus = { state: 'detached', since: new Date().toISOString() };
  private readonly listeners = new Set<(status: StorageStatus) => void>();
  private readonly cleanups: (() => void)[] = [];

  constructor(
    @Inject(PLUGIN_CONTEXT) private readonly context: PluginContext,
    @Inject(MatterConnectionService) private readonly connectionService: MatterConnectionService,
  ) {
    this.store = new MatterSidecarStore(context);
  }

  onModuleInit(): void {
    this.cleanups.push(
      this.connectionService.connection.onStateChange(() => this.follow()),
      this.connectionService.beforeStopping(() => this.stop()),
    );
    this.follow();
  }

  /**
   * Nest destroys this service before the connection service, so the graceful detach happens here: the sidecar writes
   * what it buffers while the storage still answers.
   */
  async onModuleDestroy(): Promise<void> {
    // First: the connection closing meanwhile must not drop the channel under the detach.
    for (const cleanup of this.cleanups.splice(0)) cleanup();
    let timer: NodeJS.Timeout | undefined;
    const grace = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, STOP_GRACE_MS);
      timer.unref();
    });
    await Promise.race([this.stop(), grace]);
    // A detach still under way after the grace period must not keep the storage of a stopped plugin.
    this.drop();
    // A commit still running would otherwise land after the next instance attached; same grace period.
    await Promise.race([this.previous?.drained ?? Promise.resolve(), grace]);
    clearTimeout(timer);
  }

  status(): StorageStatus {
    return this.current;
  }

  onStatusChange(listener: (status: StorageStatus) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Detaches for good: the plugin is stopping. Repeated calls share the one detach. */
  stop(): Promise<void> {
    this.stopped = true;
    clearTimeout(this.retry);
    clearTimeout(this.slow);
    this.detaching ??= this.channel?.detach() ?? Promise.resolve();
    return this.detaching;
  }

  /** Follows the connection: attached while it is up, dropped as soon as it is not. */
  private follow(): void {
    const connected = this.connectionService.connection.status().state === 'connected';
    if (!connected) return this.drop();
    if (!this.channel && !this.stopped) this.attachNow();
  }

  private drop(): void {
    clearTimeout(this.retry);
    clearTimeout(this.slow);
    const channel = this.channel;
    this.channel = null;
    this.attempt = 0;
    if (channel) this.remember(channel);
    channel?.close();
    this.set('detached');
  }

  /** Keeps what the ended channel still runs in the database, so the next attach waits for it. */
  private remember(channel: StorageChannel): void {
    const previous = { drained: channel.drained(), done: false };
    void previous.drained.then(() => (previous.done = true));
    this.previous = previous;
  }

  /**
   * The previous channel's last request (a commit the sidecar already gave up on) may still be running. Attaching
   * before it lands would let the new controller load a state that the late commit then changes, so the attach waits.
   * After `STORAGE_REQUEST_TIMEOUT_MS` the state reads `failed`; it attaches only once the request settled.
   */
  private waitForPrevious(): boolean {
    const previous = this.previous;
    if (!previous || previous.done) return false;
    if (this.waiting) return true;
    this.waiting = true;
    this.slow = setTimeout(() => {
      this.context.logger.warn?.('A Matter storage request of the previous attachment is still running.');
      this.set('failed');
    }, STORAGE_REQUEST_TIMEOUT_MS);
    this.slow.unref();
    void previous.drained.then(() => {
      clearTimeout(this.slow);
      this.waiting = false;
      if (!this.stopped) this.follow();
    });
    return true;
  }

  private attachNow(): void {
    clearTimeout(this.retry);
    if (this.waitForPrevious()) return;
    const target = this.connectionService.connection.channelTarget();
    if (!target) return;
    // The sidecar refuses it too; the secrets must not even be offered over such a link.
    if (isInsecureTransport(target.url)) return this.set('insecure_transport');
    const channel: StorageChannel = new StorageChannel({
      serve: (request) => this.store.handle(request),
      attached: () => {
        if (this.channel !== channel) return;
        this.attempt = 0;
        this.set('attached');
      },
      closed: (code) => this.onClosed(channel, code),
      warn: (message) => this.context.logger.warn?.(message),
    });
    this.channel = channel;
    this.set('attaching');
    try {
      channel.open(target);
    } catch {
      this.onClosed(channel, 'internal_error');
    }
  }

  private onClosed(channel: StorageChannel, code: string | null): void {
    if (this.channel !== channel) return;
    this.channel = null;
    this.remember(channel);
    this.set(stateFor(code));
    if (this.stopped) return;
    const delay = backoffDelay(this.attempt, Math.random);
    this.attempt += 1;
    this.retry = setTimeout(() => this.follow(), delay);
    this.retry.unref();
  }

  private set(state: StorageState): void {
    if (state === this.current.state) return;
    this.current = { state, since: new Date().toISOString() };
    for (const listener of this.listeners) {
      try {
        listener(this.current);
      } catch {
        this.context.logger.warn?.('A Matter storage status subscriber threw an error.');
      }
    }
  }
}

function stateFor(code: string | null): StorageState {
  if (code === null) return 'detached';
  if (code === 'storage_owned') return 'owned_elsewhere';
  if (code === 'insecure_transport') return 'insecure_transport';
  return 'failed';
}
