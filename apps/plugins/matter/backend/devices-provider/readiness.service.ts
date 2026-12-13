// Whether this instance can speak for the Matter devices now. Matter runs, and answers, only while this plugin's storage
// is attached to the sidecar, which happens in one Attraccess instance and follows each connection.
import { Inject, Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { MatterConnectionService } from '../connection/connection.service';
import { MatterStorageService, type StorageState } from '../storage/service';

export type Interruption =
  'sidecar_disconnected' | 'storage_detached' | 'insecure_transport' | 'other_instance' | 'reports_lost';

const BY_STORAGE: Partial<Record<StorageState, Interruption>> = {
  owned_elsewhere: 'other_instance',
  insecure_transport: 'insecure_transport',
};

@Injectable()
export class MatterReadinessService implements OnModuleInit, OnModuleDestroy {
  private readonly stops: (() => void)[] = [];
  private readonly interrupted = new Set<(reason: Interruption) => void>();
  private readonly ready = new Set<() => void>();
  private current: Interruption | null = null;

  constructor(
    @Inject(MatterConnectionService) private readonly connectionService: Pick<MatterConnectionService, 'connection'>,
    @Inject(MatterStorageService) private readonly storage: Pick<MatterStorageService, 'status' | 'onStatusChange'>,
  ) {}

  onModuleInit(): void {
    const { connection } = this.connectionService;
    this.current = this.look();
    this.stops.push(
      connection.onStateChange(() => this.follow()),
      this.storage.onStatusChange(() => this.follow()),
      connection.onReconciliationRequired(() => {
        if (this.current === null) this.announce('reports_lost');
      }),
    );
  }

  onModuleDestroy(): void {
    for (const stop of this.stops.splice(0)) stop();
    this.interrupted.clear();
    this.ready.clear();
  }

  /** Why no device can be heard now; null while they can. */
  get interruption(): Interruption | null {
    return this.current;
  }

  /** The devices are no longer heard, or (`reports_lost`) something they said got lost. */
  onInterruption(listener: (reason: Interruption) => void): () => void {
    this.interrupted.add(listener);
    return () => this.interrupted.delete(listener);
  }

  /** The devices can be heard again; what they said meanwhile is not known. */
  onReady(listener: () => void): () => void {
    this.ready.add(listener);
    return () => this.ready.delete(listener);
  }

  private look(): Interruption | null {
    if (this.connectionService.connection.status().state !== 'connected') return 'sidecar_disconnected';
    const { state } = this.storage.status();
    return state === 'attached' ? null : (BY_STORAGE[state] ?? 'storage_detached');
  }

  private follow(): void {
    const next = this.look();
    if (next === this.current) return;
    this.current = next;
    if (next) return this.announce(next);
    for (const listener of [...this.ready]) listener();
  }

  private announce(reason: Interruption): void {
    for (const listener of [...this.interrupted]) listener(reason);
  }
}
