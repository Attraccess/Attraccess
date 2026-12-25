// Tells open pages that a printer changed; they then read again what they may see.
import { Inject, Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import type { AuthenticatedUser, PluginContext } from '@attraccess/plugins-backend-sdk';
import { Observable, Subject, filter, map, throttleTime, asyncScheduler } from 'rxjs';
import { PLUGIN_CONTEXT } from '../constants';
import { PrinterConnections } from '../printers/connections.service';
import { PrinterStore } from '../printers/store';
import { PrintRecorder } from '../prints/recorder.service';
import { PrinterQueries } from './queries.service';

export const LIVE_TOPIC = 'printer';
/** A printer reports often; pages learn of it at most this often. */
const THROTTLE_MS = 2000;

@Injectable()
export class PrinterLive implements OnModuleInit, OnModuleDestroy {
  private readonly changes = new Subject<number>();
  private stop: (() => void)[] = [];

  constructor(
    @Inject(PLUGIN_CONTEXT) private readonly context: PluginContext,
    @Inject(PrinterStore) private readonly store: PrinterStore,
    @Inject(PrinterConnections) private readonly connections: PrinterConnections,
    @Inject(PrintRecorder) private readonly recorder: PrintRecorder,
    @Inject(PrinterQueries) private readonly queries: PrinterQueries,
  ) {}

  onModuleInit(): void {
    const publish = (id: number) => this.changes.next(id);
    this.stop = [
      this.connections.subscribe(({ printerId }) => publish(printerId)),
      this.store.onChange(publish),
      this.recorder.onChange(publish),
    ];
    const unregister = this.context.liveUpdates?.register({
      topic: LIVE_TOPIC,
      identifier: 'required',
      authorize: async ({ identifier }, user: AuthenticatedUser) => {
        await this.queries.visible(user, Number(identifier));
      },
      source: ({ identifier }) => this.source(Number(identifier)),
    });
    if (unregister) this.stop.push(unregister);
  }

  private source(printerId: number): Observable<{ data: { printerId: number } }> {
    return this.changes.pipe(
      filter((id) => id === printerId),
      throttleTime(THROTTLE_MS, asyncScheduler, { leading: true, trailing: true }),
      map(() => ({ data: { printerId } })),
    );
  }

  onModuleDestroy(): void {
    for (const stop of this.stop.splice(0)) stop();
  }
}
