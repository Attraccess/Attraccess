// Tells open pages that a printer changed; they then read again what they may see.
import { Inject, Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { SystemEvent, type AuthenticatedUser, type PluginContext } from '@attraccess/plugins-backend-sdk';
import {
  Observable,
  Subject,
  asyncScheduler,
  concatMap,
  distinctUntilChanged,
  filter,
  from,
  map,
  merge,
  throttleTime,
  timer,
} from 'rxjs';
import { PLUGIN_CONTEXT } from '../constants';
import { PrinterConnections } from '../printers/connections.service';
import { PrinterStore } from '../printers/store';
import { PrintRecorder } from '../prints/recorder.service';
import { PrinterQueries } from './queries.service';

export const LIVE_TOPIC = 'printer';
/** A printer reports often; pages learn of it at most this often. */
const THROTTLE_MS = 2000;
/** How often an open page's sessions are compared, for those another API instance started or ended. */
const SESSION_CHECK_MS = 15_000;
/** What a page shows also depends on who has a session on the resource. The recorder tells of ended ones. */
const SESSION_EVENTS = [
  SystemEvent.RESOURCE_USAGE_SESSION_STARTED,
  SystemEvent.RESOURCE_USAGE_SESSION_TAKEN_OVER,
] as const;

@Injectable()
export class PrinterLive implements OnModuleInit, OnModuleDestroy {
  private readonly changes = new Subject<number>();
  private stop: (() => void)[] = [];
  throttleMs = THROTTLE_MS;
  sessionCheckMs = SESSION_CHECK_MS;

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
    const sessionsChanged = async ({ resourceId }: { resourceId: number }) => {
      const printer = await this.store.byResource(resourceId).catch(() => null);
      if (printer) publish(printer.id);
    };
    for (const event of SESSION_EVENTS) {
      const subscription = this.context.onEvent(event, sessionsChanged);
      this.stop.push(() => subscription.off());
    }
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
    // The first look counts too: a session may have changed since the page read what it shows.
    const elsewhere = timer(0, this.sessionCheckMs).pipe(
      concatMap(() => from(this.sessionsOf(printerId))),
      filter((sessions) => sessions !== null),
      distinctUntilChanged(),
      map(() => printerId),
    );
    return merge(this.changes.pipe(filter((id) => id === printerId)), elsewhere).pipe(
      throttleTime(this.throttleMs, asyncScheduler, { leading: true, trailing: true }),
      map(() => ({ data: { printerId } })),
    );
  }

  /** The running sessions on the printer's resource; null when they could not be read. */
  private async sessionsOf(printerId: number): Promise<string | null> {
    try {
      const resourceId = (await this.store.get(printerId))?.resourceId ?? null;
      if (resourceId === null) return '';
      const sessions = await this.context.resourceAccess.getActiveSessions(resourceId);
      return sessions
        .map((session) => session.usageId)
        .sort()
        .join(',');
    } catch {
      return null;
    }
  }

  onModuleDestroy(): void {
    for (const stop of this.stop.splice(0)) stop();
  }
}
