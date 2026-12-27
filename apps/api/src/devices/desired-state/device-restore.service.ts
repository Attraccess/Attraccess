// Puts one device that returned back into the state flows set last. A convenience, no safety function. It asks before it
// tells: a device that is as remembered is left alone.
import { ResourceFlowNodeType } from '@attraccess/application-models';
import type { DeviceActionOutcome, DeviceDescription } from '@attraccess/plugins-backend-sdk';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { setTimeout as wait } from 'node:timers/promises';
import { auditSubjectKeyId } from '../../audit/policies/administration';
import { AUDIT_RECORDER, SYSTEM_AUDIT_ACTOR, type AuditRecorder } from '../../audit/recorder/audit-event';
import { auditedLine } from '../audited-line';
import { DeviceEvaluatorService } from '../device-evaluator.service';
import { DeviceWatchService } from '../device-watch.service';
import { DEVICE_FLOW_LOOKUP, type DeviceFlowLookup } from '../directory/device-flow-lookup.port';
import { DeviceControlService } from '../flow/device-control.service';
import { DeviceReadService } from '../flow/device-read.service';
import { AtMost } from '../model/at-most';
import { within } from '../model/deadline';
import { partOf, stateOf } from '../model/device-model';
import { deviceRefOf, partKeysOf, type DeviceRef } from '../model/node-config';
import { DeviceProviderRegistry } from '../provider-registry.service';
import { DESIRED_STATE_STORE, type DesiredStateEntry, type DesiredStateStore } from './desired-state-store.port';
import { DeviceTurnsService } from './device-turns.service';
import { isSame, outdated, outlook, restoreSteps, stepKeyOf, type Remembered, type RestoreStep } from './state-effects';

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
  /** How long a restore waits for flow actions on the same part before it steps aside and looks again. */
  turnWithinMs: 5_000,
  /** An action without a time limit must not keep flows from the device for longer than this. */
  actionWithinMs: 45_000,
};

const LOOK_UP_MS = 10_000;
/** With a server or after a restart of Attraccess all devices return at once: a Zigbee network could not answer that. */
const AT_ONCE_PER_PROVIDER = 8;
/** What was sent, whatever came of it. */
const SENT: ReadonlySet<DeviceActionOutcome> = new Set(['confirmed', 'sent', 'unconfirmed', 'rejected']);
const TRY_AGAIN: ReadonlySet<DeviceActionOutcome> = new Set(['unreachable', 'unconfirmed']);

/** A device that returned, and what came of the tries to restore it. */
export type Returned = DeviceRef & {
  /** When it was last noticed that nobody can tell how the device is: older values do not count. */
  awaySince: number;
  /** The last try did not get through to the device. */
  isOwed: boolean;
  /** Entries for which it was tried since the device was tracked. */
  tried: Set<number>;
};

type Plan = {
  steps: RestoreStep[];
  gone: DesiredStateEntry[];
  /** Those of them that hold nothing older back, nor may do so once their session has ended. */
  removable: DesiredStateEntry[];
  outrun: DesiredStateEntry[];
  /** Parts where something was refused or is missing in a session start or end that is still under way. */
  undecided: ReadonlySet<string>;
};

/** `unknown`: something could not be looked up. `pending`: something has to be waited for. */
type Pass = { unknown: boolean; pending: boolean };
type Done = { part: string; action: string; outcome: DeviceActionOutcome };
/** One restore, over both of its tries. */
type Course = {
  /** What flows set after this entry reached the device after its return. Null until the entries could be read. */
  newest: number | null;
  /** The steps that need nothing more in this try. */
  settled: Set<string>;
  results: Map<string, Done>;
};

const partKey = ({ provider, deviceId, part }: DeviceRef & { part: string }) =>
  JSON.stringify([provider, deviceId, part]);

@Injectable()
export class DeviceRestoreService {
  private readonly logger = new Logger(DeviceRestoreService.name);
  private readonly atMost = new AtMost(AT_ONCE_PER_PROVIDER);

  constructor(
    @Inject(DESIRED_STATE_STORE) private readonly store: DesiredStateStore,
    private readonly turns: DeviceTurnsService,
    private readonly registry: DeviceProviderRegistry,
    private readonly devices: DeviceWatchService,
    private readonly evaluator: DeviceEvaluatorService,
    private readonly reads: DeviceReadService,
    private readonly controls: DeviceControlService,
    @Inject(DEVICE_FLOW_LOOKUP) private readonly flows: DeviceFlowLookup,
    @Inject(AUDIT_RECORDER) private readonly audit: AuditRecorder,
  ) {}

  /** Drops what no enabled flow controls any more and what a newer entry replaced; answers what is left. */
  async prune(device?: DeviceRef): Promise<DesiredStateEntry[]> {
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

  /** Tries it, and once more a while later what did not get through. `signal` ends it, as when the device goes again. */
  async restore(device: Returned, signal: AbortSignal): Promise<void> {
    const course: Course = { newest: null, settled: new Set(), results: new Map() };
    device.isOwed = false;
    for (const isLast of [false, true]) {
      let pass = await this.look(device, course, isLast, signal);
      while (pass.pending && !signal.aborted) {
        await pause(RECOVERY_TIMING.settleEveryMs, signal);
        if (!signal.aborted) pass = await this.look(device, course, isLast, signal);
      }
      if (signal.aborted) return;
      const failed = [...course.results].filter(([, { outcome }]) => TRY_AGAIN.has(outcome)).map(([key]) => key);
      device.isOwed = failed.length > 0 || pass.unknown;
      if (isLast || !device.isOwed) return;
      await pause(RECOVERY_TIMING.retryAfterMs, signal);
      if (signal.aborted) return;
      for (const key of failed) course.settled.delete(key);
    }
  }

  /** Never throws: the database may return later than the device after the same power cut. */
  private look(device: Returned, course: Course, isLast: boolean, signal: AbortSignal): Promise<Pass> {
    return this.atMost.run(device.provider, async () => {
      try {
        if (signal.aborted) return { unknown: false, pending: false };
        if (course.newest === null) {
          const entries = await this.prune(device);
          // What the device refused was not tried: it counts, and is told, once the session ended all the same.
          for (const { id, refused } of entries) if (!refused) device.tried.add(id);
          course.newest = Math.max(0, ...entries.map(({ id }) => id));
        }
        return await this.pass(device, course, course.newest, isLast, signal);
      } catch (error) {
        this.logger.warn(`The device ${device.deviceId} could not be restored now: ${String(error)}`);
        return { unknown: true, pending: false };
      }
    });
  }

  /** One look at everything that is remembered. */
  private async pass(
    device: Returned,
    { settled, results }: Course,
    newest: number,
    isLast: boolean,
    signal: AbortSignal,
  ): Promise<Pass> {
    const pass: Pass = { unknown: false, pending: false };
    const description = await this.described(device);
    if (!description) return { unknown: true, pending: false };
    const { steps, gone, removable, outrun, undecided } = await this.plan(device, description);
    // What the device refused may still count: until that is known, what was before it does not.
    if (undecided.size > 0) pass.pending = true;
    // A device that just returned may not list everything yet: only what is still missing at the second look is over.
    if (gone.length > 0 && !isLast) pass.unknown = true;
    await this.store.remove([...outrun, ...(isLast ? removable : [])].map(({ id }) => id));
    for (const planned of steps) {
      const { entry } = planned;
      const key = stepKeyOf(planned);
      if (signal.aborted) return pass;
      if (settled.has(key)) continue;
      // A session start or end is under way; whether it counts is known when it is over.
      if (entry.attemptId !== null || undecided.has(entry.part)) {
        pass.pending = true;
        continue;
      }
      // Told after the device returned: that is newer than anything the interruption did.
      if (entry.id > newest && entry.delivered) continue;
      // Without the turn: a device may take a while to say how it is, and no flow should wait for that.
      if (await this.isAsRemembered(device, description, planned)) {
        settled.add(key);
        // The first try did reach the device, although it did not say so.
        const isLate = results.has(key);
        if (isLate) results.set(key, { part: entry.part, action: planned.action, outcome: 'confirmed' });
        await this.note(device, entry, isLate ? results : null, true);
        continue;
      }
      if (signal.aborted) return pass;
      const release = await this.turns.take(device, entry.part, 'restore', RECOVERY_TIMING.turnWithinMs);
      if (!release) {
        pass.pending = true;
        continue;
      }
      try {
        // A flow may have told the device something, or somebody may have changed the setting, while this waited.
        const now = await this.plan(device, description);
        const step = now.steps.find((one) => stepKeyOf(one) === key);
        if (!step || step.entry.attemptId !== null || now.undecided.has(entry.part)) {
          // What took its place may still be undone: then this one counts again.
          pass.pending = true;
          continue;
        }
        settled.add(key);
        if (signal.aborted || !this.evaluator.holds(device.provider)) return pass;
        const done = await this.tell(device, description, step);
        results.set(key, done);
        await this.note(device, entry, results, !TRY_AGAIN.has(done.outcome));
      } finally {
        await release().catch(() => undefined);
      }
    }
    return pass;
  }

  /** Writes down what came of it. The device was told: what goes wrong here changes nothing about that. */
  private async note(
    device: DeviceRef,
    { id }: DesiredStateEntry,
    results: ReadonlyMap<string, Done> | null,
    isDelivered: boolean,
  ): Promise<void> {
    try {
      if (isDelivered) await this.store.markDelivered([id]);
      if (!results) return;
      await this.store.saveLastRestore(device, { at: new Date().toISOString(), results: [...results.values()] });
    } catch (error) {
      this.logger.warn(`What was restored on the device ${device.deviceId} could not be noted: ${String(error)}`);
    }
  }

  private async plan(device: DeviceRef, description: DeviceDescription): Promise<Plan> {
    const [{ mode }, entries] = await Promise.all([this.store.interruption(device), this.store.entries(device)]);
    const found = outlook(entries, description);
    const undecided = entries.filter(
      (entry) => entry.attemptId !== null && (entry.refused || found.gone.includes(entry)),
    );
    return {
      steps: mode === 'none' ? [] : restoreSteps(found, description, mode),
      gone: found.gone,
      removable: found.gone.filter(
        (entry) =>
          entry.attemptId === null &&
          (!entry.effects || !entries.some(({ part, id }) => part === entry.part && id < entry.id)),
      ),
      outrun: found.outrun,
      undecided: new Set(undecided.map(({ part }) => part)),
    };
  }

  private async described({ provider, deviceId }: DeviceRef): Promise<DeviceDescription | null> {
    try {
      return await within(LOOK_UP_MS, this.registry.describe(provider, deviceId));
    } catch {
      return null;
    }
  }

  private async isAsRemembered(
    device: Returned,
    description: DeviceDescription,
    { states }: RestoreStep,
  ): Promise<boolean> {
    const found = await Promise.all(states.map((one) => this.isStill(device, description, one)));
    return found.every(Boolean);
  }

  /** Whether the device says itself that it is as remembered. What it said before it was away does not count. */
  private async isStill(
    { provider, deviceId, awaySince }: Returned,
    description: DeviceDescription,
    { part, state, value }: Remembered,
  ): Promise<boolean> {
    const definition = stateOf(description, part, state);
    if (!definition) return false;
    if (definition.readable) {
      const reading = await this.reads.readDescribed({ provider, deviceId }, { part, state }, description);
      // A provider that cannot tell an answer from an old value says so: better told once too often than left as it is.
      return reading.available && reading.freshness !== 'unknown' && isSame(value, reading.value, definition);
    }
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

  private async tell(device: DeviceRef, description: DeviceDescription, step: RestoreStep): Promise<Done> {
    const { part } = step.entry;
    const answer = await within(
      RECOVERY_TIMING.actionWithinMs,
      this.controls.execute(device, [part], step.action, step.arguments, {
        origin: 'restore',
        correlationId: null,
        flow: null,
      }),
    );
    const outcome = answer?.outcome ?? 'unconfirmed';
    this.logger.log(`The device ${device.deviceId} returned: "${step.action}" on ${part} was ${outcome}`);
    if (SENT.has(outcome)) {
      const action = partOf(description, part)?.actions.find(({ key }) => key === step.action);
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
          partKey: auditedLine(part),
          actionName: auditedLine(action?.name.en ?? step.action),
          actionOutcome: outcome,
        },
      });
    }
    return { part, action: step.action, outcome };
  }
}

/** Ends early, without an error, when the restore is over. */
const pause = (ms: number, signal: AbortSignal): Promise<void> =>
  wait(ms, undefined, { signal }).catch(() => undefined);
