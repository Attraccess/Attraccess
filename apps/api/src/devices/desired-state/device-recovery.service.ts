// Puts devices back into the state flows set last, after they were away: a power cut, a lost connection, a restart of
// Attraccess or of a plugin. A convenience, no safety function. Only the instance that holds a provider's lock does it,
// once for each time a device returns. It asks before it tells: a device that is as remembered is left alone.
import type { DeviceActionOutcome, DeviceDescription } from '@attraccess/plugins-backend-sdk';
import { ResourceFlowNodeType } from '@attraccess/application-models';
import { Inject, Injectable, Logger, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { AUDIT_RECORDER, SYSTEM_AUDIT_ACTOR, type AuditRecorder } from '../../audit/recorder/audit-event';
import { auditSubjectKeyId } from '../../audit/policies/administration';
import { FlowDefinitionsChangedEvent } from '../../resources/flows/events/flow-definitions-changed.event';
import { auditedLine } from '../audited-line';
import { DeviceEvaluatorService } from '../device-evaluator.service';
import { DeviceWatchService, type DeviceUpdate } from '../device-watch.service';
import { DEVICE_FLOW_LOOKUP, type DeviceFlowLookup } from '../directory/device-flow-lookup.port';
import { DeviceControlService } from '../flow/device-control.service';
import { DeviceReadService } from '../flow/device-read.service';
import { within } from '../model/deadline';
import { partOf, stateOf, type DeviceModel } from '../model/device-model';
import { deviceRefOf, partKeysOf, type DeviceRef } from '../model/node-config';
import { DeviceProviderRegistry } from '../provider-registry.service';
import { DESIRED_STATE_STORE, type DesiredStateEntry, type DesiredStateStore } from './desired-state-store.port';
import { DesiredStateLedger } from './desired-state-ledger.service';
import { DeviceTurnsService } from './device-turns.service';
import { isSame, outdated, outlook, restoreSteps, type Remembered, type RestoreStep } from './state-effects';

export const RECOVERY_TIMING = {
  /** Another instance may have run a flow or changed one. */
  refreshEveryMs: 10_000,
  /** A restore the device did not take is tried once more after this. */
  retryAfterMs: 30_000,
  /** How often a session start or end that is still running is looked at again. */
  settleEveryMs: 3_000,
  /** How long a device that only reports its values may take to report one after it returned. */
  reportWithinMs: 5_000,
  /** A device whose health nobody can tell counts as back after this, once its MQTT server is. */
  unknownAfterMs: 10_000,
  /** How long a restore waits for flow actions on the same part before it looks again. */
  turnWithinMs: 30_000,
};

const RECOVERY = 'recovery';
const LOOK_UP_MS = 10_000;
/** What was sent, whatever came of it. */
const SENT: ReadonlySet<DeviceActionOutcome> = new Set(['confirmed', 'sent', 'unconfirmed', 'rejected']);
const TRY_AGAIN: ReadonlySet<DeviceActionOutcome> = new Set(['unreachable', 'unconfirmed']);

type Tracked = DeviceRef & {
  release: () => void;
  /** Null until it is known for the first time. */
  isHere: boolean | null;
  /** A device whose first state was just written down is where it should be: finding it is no return. */
  isBaseline: boolean;
  /** When it was last noticed that nobody can tell how the device is: older values do not count. */
  awaySince: number;
  /** Nobody could tell for a while how the device is, though it was not away: its runtime is replaced, for example. */
  isUnsure: boolean;
  /** The last try did not get through to the device. */
  isOwed: boolean;
  /** Ends the restore that is under way. */
  run: AbortController | null;
  unknownTimer: NodeJS.Timeout | null;
  /** Entries the device was not told, for which it was tried without a return of the device. */
  tried: Set<number>;
};

/** `unknown`: the device could not be looked up. `pending`: something has to be waited for. */
type Pass = { unknown: boolean; pending: boolean };
type Done = { part: string; action: string; outcome: DeviceActionOutcome };

const keyOf = ({ provider, deviceId }: DeviceRef) => JSON.stringify([provider, deviceId]);
const partKey = ({ provider, deviceId, part }: DeviceRef & { part: string }) =>
  JSON.stringify([provider, deviceId, part]);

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
    private readonly turns: DeviceTurnsService,
    private readonly registry: DeviceProviderRegistry,
    private readonly devices: DeviceWatchService,
    private readonly evaluator: DeviceEvaluatorService,
    private readonly reads: DeviceReadService,
    private readonly controls: DeviceControlService,
    @Inject(DEVICE_FLOW_LOOKUP) private readonly flows: DeviceFlowLookup,
    @Inject(AUDIT_RECORDER) private readonly audit: AuditRecorder,
  ) {}

  onApplicationBootstrap(): void {
    this.stops.push(
      this.devices.onUpdate((model, update) => this.updated(model, update)),
      this.evaluator.onChange((provider, holds, atOnce) => this.evaluationChanged(provider, holds, atOnce)),
      this.ledger.onWritten(() => void this.refresh()),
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
    for (const entry of await this.prune()) {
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

  /** Drops what no enabled flow controls any more and what a newer entry replaced; answers what is left. */
  private async prune(device?: DeviceRef): Promise<DesiredStateEntry[]> {
    // The entries first: one that is written after a look at the flows would otherwise be taken for a leftover.
    const entries = await this.store.entries(device);
    if (entries.length === 0) return [];
    const controlled = new Set(
      (await this.flows.findDeviceNodes(device ? { provider: device.provider, deviceId: device.deviceId } : {}))
        .filter(({ type, flow }) => type === ResourceFlowNodeType.OUTPUT_DEVICE_CONTROL && flow.enabled)
        .flatMap(({ data }) => {
          const controls = deviceRefOf(data);
          return controls ? partKeysOf(data).map((part) => partKey({ ...controls, part })) : [];
        }),
    );
    const byPart = new Map<string, DesiredStateEntry[]>();
    for (const entry of entries) byPart.set(partKey(entry), [...(byPart.get(partKey(entry)) ?? []), entry]);
    const replaced = new Set([...byPart.values()].flatMap(outdated));
    const isKept = (entry: DesiredStateEntry) => controlled.has(partKey(entry)) && !replaced.has(entry);
    await this.store.remove(entries.filter((entry) => !isKept(entry)).map(({ id }) => id));
    return entries.filter(isKept);
  }

  // --- watching --------------------------------------------------------------------------------------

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

  // --- restoring -------------------------------------------------------------------------------------

  private start(tracked: Tracked): void {
    tracked.run?.abort();
    const run = new AbortController();
    tracked.run = run;
    void this.restore(tracked, run.signal)
      .catch((error) => this.logger.error(`The device ${tracked.deviceId} could not be restored`, stackOf(error)))
      .finally(() => {
        if (tracked.run === run) tracked.run = null;
      });
  }

  private async restore(tracked: Tracked, signal: AbortSignal): Promise<void> {
    const entries = await this.prune(tracked);
    for (const { id } of entries) tracked.tried.add(id);
    // What flows set from now on reached the device after its return.
    const newest = Math.max(0, ...entries.map(({ id }) => id));
    tracked.isOwed = false;
    const settled = new Set<number>();
    const results = new Map<number, Done>();
    for (const isLast of [false, true]) {
      let pass = await this.pass(tracked, newest, settled, results, signal);
      while (pass.pending && !signal.aborted) {
        await pause(RECOVERY_TIMING.settleEveryMs, signal);
        if (!signal.aborted) pass = await this.pass(tracked, newest, settled, results, signal);
      }
      const failed = [...results].filter(([, { outcome }]) => TRY_AGAIN.has(outcome)).map(([id]) => id);
      if (isLast || signal.aborted || (failed.length === 0 && !pass.unknown)) return;
      await pause(RECOVERY_TIMING.retryAfterMs, signal);
      if (signal.aborted) return;
      for (const id of failed) settled.delete(id);
    }
  }

  /** One look at everything that is remembered. `settled`: entries that need nothing more in this try. */
  private async pass(
    tracked: Tracked,
    newest: number,
    settled: Set<number>,
    results: Map<number, Done>,
    signal: AbortSignal,
  ): Promise<Pass> {
    const pass: Pass = { unknown: false, pending: false };
    const description = await this.described(tracked);
    if (!description) return { unknown: true, pending: false };
    for (const planned of await this.plan(tracked, description, true)) {
      const { entry } = planned;
      if (signal.aborted) return pass;
      if (settled.has(entry.id)) continue;
      // A session start or end is under way; whether it counts is known when it is over.
      if (entry.attemptId !== null) {
        pass.pending = true;
        continue;
      }
      // Told after the device returned: that is newer than anything the interruption did.
      if (entry.id > newest && entry.delivered) continue;
      // Without the turn: a device may take a while to say how it is, and no flow should wait for that.
      if (await this.isAsRemembered(tracked, description, planned)) {
        settled.add(entry.id);
        await this.store.markDelivered([entry.id]);
        continue;
      }
      if (signal.aborted) return pass;
      const release = await this.turns.take(tracked, entry.part, 'restore', RECOVERY_TIMING.turnWithinMs);
      if (!release) {
        pass.pending = true;
        continue;
      }
      try {
        // A flow may have told the device something, or somebody may have changed the setting, while this waited.
        const step = (await this.plan(tracked, description)).find((one) => one.entry.id === entry.id);
        if (!step || step.entry.attemptId !== null) {
          pass.pending ||= step !== undefined;
          continue;
        }
        settled.add(entry.id);
        if (signal.aborted || !this.evaluator.holds(tracked.provider)) return pass;
        const done = await this.repeat(tracked, description, step);
        results.set(entry.id, done);
        tracked.isOwed = [...results.values()].some((one) => TRY_AGAIN.has(one.outcome));
        if (!TRY_AGAIN.has(done.outcome)) await this.store.markDelivered([entry.id]);
        await this.store.saveLastRestore(tracked, { at: new Date().toISOString(), results: [...results.values()] });
      } finally {
        await release().catch(() => undefined);
      }
    }
    return pass;
  }

  private async plan(device: DeviceRef, description: DeviceDescription, forget = false): Promise<RestoreStep[]> {
    const [{ mode }, entries] = await Promise.all([this.store.interruption(device), this.store.entries(device)]);
    const { remembered, gone } = outlook(entries, description);
    if (forget && gone.length > 0) await this.store.remove(gone.map(({ id }) => id));
    return mode === 'none' ? [] : restoreSteps(remembered, description, mode);
  }

  private async described({ provider, deviceId }: DeviceRef): Promise<DeviceDescription | null> {
    try {
      return await within(LOOK_UP_MS, this.registry.describe(provider, deviceId));
    } catch {
      return null;
    }
  }

  private async isAsRemembered(
    tracked: Tracked,
    description: DeviceDescription,
    { states }: RestoreStep,
  ): Promise<boolean> {
    const found = await Promise.all(states.map((one) => this.isStill(tracked, description, one)));
    return found.every(Boolean);
  }

  /** Whether the device says itself that it is as remembered. What it said before it was away does not count. */
  private async isStill(
    tracked: Tracked,
    description: DeviceDescription,
    { part, state, value }: Remembered,
  ): Promise<boolean> {
    const definition = stateOf(description, part, state);
    if (!definition) return false;
    if (definition.readable) {
      const reading = await this.reads.readDescribed(tracked, { part, state }, description);
      return reading.available && isSame(value, reading.value, definition);
    }
    const { provider, deviceId, awaySince } = tracked;
    const reading = await this.devices.until(
      provider,
      deviceId,
      [{ part, state }],
      RECOVERY_TIMING.reportWithinMs,
      (model) => {
        const told = model.reading(part, state);
        const isNew = told?.available && told.observedAt !== null && Date.parse(told.observedAt) > awaySince;
        return isNew ? told : null;
      },
    );
    return reading !== null && isSame(value, reading.value, definition);
  }

  private async repeat(device: DeviceRef, description: DeviceDescription, { entry }: RestoreStep): Promise<Done> {
    const { outcome } = await this.controls.execute(device, [entry.part], entry.action, entry.arguments, {
      origin: 'restore',
      correlationId: null,
      flow: null,
    });
    this.logger.log(`The device ${device.deviceId} returned: "${entry.action}" on ${entry.part} was ${outcome}`);
    if (SENT.has(outcome)) {
      const action = partOf(description, entry.part)?.actions.find(({ key }) => key === entry.action);
      await this.audit.record({
        domain: 'administration',
        action: 'device.state_restored',
        actor: SYSTEM_AUDIT_ACTOR,
        subject: { type: 'device', id: auditSubjectKeyId(`${device.provider}/${device.deviceId}`) },
        outcome: outcome === 'confirmed' || outcome === 'sent' ? 'succeeded' : 'failed',
        details: {
          provider: auditedLine(device.provider),
          deviceId: auditedLine(device.deviceId),
          deviceName: auditedLine(description.name),
          partKey: auditedLine(entry.part),
          actionName: auditedLine(action?.name.en ?? entry.action),
          actionOutcome: outcome,
        },
      });
    }
    return { part: entry.part, action: entry.action, outcome };
  }
}

/** Ends early, without an error, when the restore is over. */
const pause = (ms: number, signal: AbortSignal): Promise<void> =>
  new Promise((resolve) => {
    if (signal.aborted) return resolve();
    const finish = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', finish);
      resolve();
    };
    const timer = setTimeout(finish, ms);
    signal.addEventListener('abort', finish);
  });

const stackOf = (error: unknown) => (error instanceof Error ? error.stack : String(error));
