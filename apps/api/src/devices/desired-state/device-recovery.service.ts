// Notices when devices that flows set something on return: after a power cut, a lost connection, a restart of Attraccess
// or of a plugin. `DeviceRestoreService` then puts them back into that state. Only the instance that holds a provider's
// lock does it, once for each time a device returns.
import { Inject, Injectable, Logger, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { FlowDefinitionsChangedEvent } from '../../resources/flows/events/flow-definitions-changed.event';
import { DeviceEvaluatorService } from '../device-evaluator.service';
import { DeviceWatchService, type DeviceUpdate } from '../device-watch.service';
import type { DeviceModel } from '../model/device-model';
import type { DeviceRef } from '../model/node-config';
import { DESIRED_STATE_STORE, type DesiredStateStore } from './desired-state-store.port';
import { DesiredStateLedger } from './desired-state-ledger.service';
import { DeviceRestoreService, RECOVERY_TIMING, type Returned } from './device-restore.service';

const RECOVERY = 'recovery';
type Tracked = Returned & {
  release: () => void;
  /** Null until it is known for the first time. */
  isHere: boolean | null;
  /** A device whose first state was just written down is where it should be: finding it is no return. */
  isBaseline: boolean;
  /** Nobody could tell for a while how the device is, though it was not away: its runtime is replaced, for example. */
  isUnsure: boolean;
  /** Ends the restore that is under way. */
  run: AbortController | null;
  unknownTimer: NodeJS.Timeout | null;
};

const keyOf = ({ provider, deviceId }: DeviceRef) => JSON.stringify([provider, deviceId]);

@Injectable()
export class DeviceRecoveryService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(DeviceRecoveryService.name);
  private readonly tracked = new Map<string, Tracked>();
  /** The devices with entries as last read; null before the first look. */
  private known: Map<string, DeviceRef> | null = null;
  /** Those of them that had none before and are not watched yet. */
  private added: ReadonlySet<string> = new Set();
  private readonly stops: (() => void)[] = [];
  private refreshing: Promise<void> | undefined;
  private again = false;
  private closed = false;

  constructor(
    @Inject(DESIRED_STATE_STORE) private readonly store: DesiredStateStore,
    private readonly ledger: DesiredStateLedger,
    private readonly devices: DeviceWatchService,
    private readonly evaluator: DeviceEvaluatorService,
    private readonly restores: DeviceRestoreService,
  ) {}

  onApplicationBootstrap(): void {
    this.stops.push(
      this.devices.onUpdate((model, update) => this.updated(model, update)),
      this.evaluator.onChange((provider, holds, atOnce) => this.evaluationChanged(provider, holds, atOnce)),
      this.ledger.onWritten((device, isDone) => {
        // One that is known already and was told needs nothing: a flow that dims a light does so many times.
        if (!isDone || !this.known?.has(keyOf(device))) void this.refresh();
      }),
    );
    const timer = setInterval(() => void this.refresh(), RECOVERY_TIMING.refreshEveryMs);
    timer.unref?.();
    this.stops.push(() => clearInterval(timer));
    void this.refresh();
  }

  onModuleDestroy(): void {
    this.closed = true;
    for (const stop of this.stops.splice(0)) stop();
    for (const tracked of [...this.tracked.values()]) this.untrack(tracked);
  }

  @OnEvent(FlowDefinitionsChangedEvent.EVENT_NAME)
  flowsChanged(): void {
    if (this.known) void this.refresh();
  }

  /** Reads what is remembered, forgets what no flow controls any more and watches the rest. Never throws. */
  refresh(): Promise<void> {
    if (this.refreshing) {
      this.again = true;
      return this.refreshing;
    }
    this.refreshing = (async () => {
      do {
        this.again = false;
        try {
          await this.look();
        } catch (error) {
          this.logger.warn(`The remembered states of the devices could not be read: ${String(error)}`);
        }
      } while (this.again && !this.closed);
    })().finally(() => (this.refreshing = undefined));
    return this.refreshing;
  }

  private async look(): Promise<void> {
    const isFirst = this.known === null;
    const found = new Map<string, DeviceRef>();
    const owed = new Map<string, number[]>();
    for (const entry of await this.restores.prune()) {
      const key = keyOf(entry);
      found.set(key, { provider: entry.provider, deviceId: entry.deviceId });
      if (entry.delivered || entry.refused || entry.attemptId !== null) continue;
      owed.set(key, [...(owed.get(key) ?? []), entry.id]);
    }
    if (this.closed) return;
    // Several devices of one session start come one after the other, and the lock of their provider may take longer.
    const isNew = (key: string) => !this.known?.has(key) || (this.added.has(key) && !this.tracked.has(key));
    this.added = new Set(isFirst ? [] : [...found.keys()].filter(isNew));
    this.known = found;
    this.evaluator.want(new Set([...found.values()].map(({ provider }) => provider)), RECOVERY);
    for (const [key, tracked] of [...this.tracked]) if (!found.has(key)) this.untrack(tracked);
    for (const [key, device] of found) {
      if (this.evaluator.holds(device.provider)) this.track(device, this.added.has(key));
    }
    for (const [key, ids] of owed) this.settleDebt(this.tracked.get(key), ids);
  }

  private track(device: DeviceRef, isBaseline: boolean): void {
    const key = keyOf(device);
    if (this.tracked.has(key)) return;
    const tracked: Tracked = {
      ...device,
      release: () => undefined,
      isHere: null,
      isBaseline,
      awaySince: Date.now(),
      isUnsure: false,
      isOwed: false,
      run: null,
      unknownTimer: null,
      tried: new Set(),
    };
    this.tracked.set(key, tracked);
    tracked.release = this.devices.watch(device.provider, device.deviceId, [], { health: true });
    const model = this.devices.model(device.provider, device.deviceId);
    if (model) this.judge(tracked, model);
  }

  private untrack(tracked: Tracked): void {
    this.tracked.delete(keyOf(tracked));
    this.leave(tracked);
    tracked.release();
  }

  private leave(tracked: Tracked): void {
    tracked.run?.abort();
    tracked.run = null;
    if (tracked.unknownTimer) clearTimeout(tracked.unknownTimer);
    tracked.unknownTimer = null;
  }

  private evaluationChanged(provider: string, holds: boolean, atOnce: boolean): void {
    if (!holds) {
      for (const tracked of [...this.tracked.values()]) if (tracked.provider === provider) this.untrack(tracked);
      return;
    }
    // Nobody watched its devices until now, so the first time each is found counts as its return. Not when the lock was
    // only asked for because a flow just set the first state of one of them.
    for (const [key, device] of this.known ?? []) {
      if (device.provider === provider) this.track(device, atOnce && this.added.has(key));
    }
  }

  private updated(model: DeviceModel, update: DeviceUpdate): void {
    if (update.kind === 'readings' || update.kind === 'event' || update.kind === 'verified') return;
    const tracked = this.tracked.get(keyOf(model));
    if (tracked) this.judge(tracked, model, update.kind === 'interrupted');
  }

  private judge(tracked: Tracked, model: DeviceModel, interrupted = false): void {
    if (model.gone) {
      this.leave(tracked);
      void this.store
        .entries(tracked)
        .then((entries) => this.store.remove(entries.map(({ id }) => id)))
        .then(() => this.refresh())
        .catch((error) => this.logger.warn(`The states of a device that is gone were not deleted: ${String(error)}`));
      return;
    }
    if (interrupted || model.interruption !== null) return this.wentAway(tracked);
    if (!model.known) return;
    switch (model.health.state) {
      case 'reachable':
        this.isBack(tracked);
        tracked.isUnsure = false;
        return;
      case 'unreachable':
      case 'stale':
      case 'faulted':
        return this.wentAway(tracked);
      case 'unknown':
        // An MQTT device that does not say whether it is online: after its server returned nothing better will come.
        tracked.isUnsure = true;
        if (tracked.isHere || tracked.unknownTimer) return;
        tracked.unknownTimer = setTimeout(() => this.isBack(tracked), RECOVERY_TIMING.unknownAfterMs);
        tracked.unknownTimer.unref?.();
        return;
      case 'sleeping':
        // A device that sleeps is as it was: waking up is no return.
        return;
    }
  }

  private wentAway(tracked: Tracked): void {
    this.leave(tracked);
    tracked.isHere = false;
    tracked.isBaseline = false;
    tracked.awaySince = Date.now();
  }

  private isBack(tracked: Tracked): void {
    if (tracked.unknownTimer) clearTimeout(tracked.unknownTimer);
    tracked.unknownTimer = null;
    if (tracked.isHere) {
      // It counted as back too early and could not be told: now it says itself that it is there.
      if (tracked.isUnsure && tracked.isOwed) this.start(tracked);
      return;
    }
    tracked.isHere = true;
    if (tracked.isBaseline) return;
    this.start(tracked);
  }

  /** A device that is there but was not told something, because it did not answer for a moment, is told once more. */
  private settleDebt(tracked: Tracked | undefined, ids: readonly number[]): void {
    if (!tracked?.isHere || tracked.run) return;
    const open = ids.filter((id) => !tracked.tried.has(id));
    if (open.length === 0) return;
    for (const id of open) tracked.tried.add(id);
    this.start(tracked);
  }

  private start(tracked: Tracked): void {
    tracked.run?.abort();
    const run = new AbortController();
    tracked.run = run;
    void this.restores
      .restore(tracked, run.signal)
      .catch((error) => this.logger.error(`The device ${tracked.deviceId} could not be restored`, stackOf(error)))
      .finally(() => {
        if (tracked.run === run) tracked.run = null;
      });
  }
}

const stackOf = (error: unknown) => (error instanceof Error ? error.stack : String(error));
