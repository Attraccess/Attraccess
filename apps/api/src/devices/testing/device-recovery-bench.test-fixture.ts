import { ResourceFlowNodeType } from '@attraccess/application-models';
import { deviceReading, type DeviceActionOutcome, type DeviceDescription } from '@attraccess/plugins-backend-sdk';
import { DeviceControlExecutor } from '../../resources/flows/node-executors/device-control.executor';
import type { NodeExecutionContext } from '../../resources/flows/node-executors/node-executor.interface';
import { DeviceFlowRig, InMemoryEvaluationLock, quiet } from './device-flow-rig.test-fixture';
import { InMemoryDesiredStateStore, InMemoryTurnLock } from './desired-state-store.test-fixture';
import { FakeDeviceProvider } from './fake-device-provider.test-fixture';
import { RECOVERY_TIMING } from '../desired-state/device-restore.service';

export const text = (value: string) => ({ en: value, de: value });
const quick = { timeoutSeconds: 1, confirms: true };

/** A lamp on two parts: a switch, a brightness and a relay nobody can ask; and actions that must never be repeated. */
export const lamp = (): DeviceDescription => ({
  id: 'plug',
  name: 'Laser plug',
  health: { state: 'reachable', reason: null, since: null },
  parts: ['main', 'second'].map((key) => ({
    key,
    name: text(key),
    states: [
      { key: 'on', name: text('On'), type: 'boolean' as const, readable: true },
      { key: 'level', name: text('Level'), type: 'number' as const, min: 0, max: 100, readable: true },
      { key: 'relay', name: text('Relay'), type: 'boolean' as const },
    ],
    events: [],
    actions: [
      { key: 'on', name: text('On'), ...quick, sets: [{ state: 'on', value: true }] },
      { key: 'off', name: text('Off'), ...quick, sets: [{ state: 'on', value: false }] },
      {
        key: 'dim',
        name: text('Dim'),
        ...quick,
        arguments: [{ key: 'level', name: text('Level'), type: 'number' as const, min: 0, max: 100, required: true }],
        sets: [
          { state: 'level', argument: 'level' },
          { state: 'on', argument: 'level' },
        ],
      },
      {
        key: 'relay',
        name: text('Relay'),
        ...quick,
        arguments: [{ key: 'value', name: text('On'), type: 'boolean' as const, required: true }],
        sets: [{ state: 'relay', argument: 'value' }],
      },
      { key: 'toggle', name: text('Toggle'), ...quick },
      { key: 'unlock', name: text('Unlock'), ...quick },
    ],
  })),
});

export type Behaviour = 'fail-flow' | 'failure-output' | 'log-and-continue';
export type Run = {
  parts?: string[];
  args?: Record<string, unknown>;
  behaviour?: Behaviour;
  attemptId?: string;
  isTestRun?: boolean;
  opensDoor?: boolean;
  resourceId?: number;
};

const rigs: DeviceFlowRig[] = [];
const timing = { ...RECOVERY_TIMING };

/** One API instance with the lamp, and what it told the lamp after everything before was cleared. */
export class Bench {
  readonly rig: DeviceFlowRig;
  readonly lamp: FakeDeviceProvider;

  constructor(
    readonly store = new InMemoryDesiredStateStore(),
    lock = new InMemoryEvaluationLock(),
    turns = new InMemoryTurnLock(),
    device = lamp(),
  ) {
    this.rig = new DeviceFlowRig(lock, store, turns);
    rigs.push(this.rig);
    this.lamp = new FakeDeviceProvider(device);
    this.rig.addNode(ResourceFlowNodeType.OUTPUT_DEVICE_CONTROL, {
      provider: 'fake',
      deviceId: 'plug',
      parts: ['main', 'second'],
      action: 'on',
    });
  }

  async start({ offer = true } = {}): Promise<this> {
    if (offer) this.rig.offer('fake', this.lamp);
    this.rig.recovery.onApplicationBootstrap();
    await quiet();
    return this;
  }

  /** What a control node of a flow does; resolves whether it failed. */
  async flow(
    action: string,
    { parts = ['main'], args = {}, behaviour, attemptId, resourceId = 1, ...about }: Run = {},
  ) {
    const data = {
      provider: 'fake',
      deviceId: 'plug',
      parts,
      action,
      ...(behaviour && { failureBehavior: behaviour }),
      ...Object.fromEntries(Object.entries(args).map(([key, value]) => [`arg_${key}`, value])),
    };
    const node = { id: 'node-1', type: ResourceFlowNodeType.OUTPUT_DEVICE_CONTROL, data };
    const context = {
      flowRunId: 'run-1',
      originAttemptId: attemptId,
      resourceId,
      ...about,
      compileTemplate: (template: string) => template,
    };
    const failed = await new DeviceControlExecutor(this.rig.controls)
      .execute(node as never, {}, context as unknown as NodeExecutionContext)
      .then(() => false)
      .catch(() => true);
    await quiet();
    // What a restore sent meanwhile stays: it would be wrong, or is what a test waits for.
    const { executed } = this.lamp;
    executed.splice(0, executed.length, ...executed.filter(({ origin }) => origin !== 'flow'));
    return failed;
  }

  answer(outcome: DeviceActionOutcome) {
    this.lamp.answer = async () => ({ outcome });
  }

  /** The power goes, and comes back with the lamp in this state. */
  async powerCut(after: Partial<Record<'on' | 'level' | 'relay', boolean | number>> = {}, part = 'main') {
    this.lamp.health('unreachable');
    await quiet(5);
    for (const [state, value] of Object.entries(after)) {
      this.lamp.values.set(`${part}/${state}`, deviceReading(value, { observedAt: new Date().toISOString() }));
    }
    this.lamp.health('reachable');
    await quiet(60);
  }

  get told() {
    return this.lamp.executed.map(({ part, action, arguments: args, origin }) => ({ part, action, args, origin }));
  }

  get actions() {
    return this.lamp.executed.map(({ part, action }) => (part === 'main' ? action : `${part}/${action}`));
  }

  async remembered() {
    const rows = await this.store.entries();
    return rows.filter(({ refused }) => !refused).map(({ part, action, delivered }) => ({ part, action, delivered }));
  }
}

export const bench = (...given: ConstructorParameters<typeof Bench>) => new Bench(...given).start();

/** Short waits for the tests of a file, and every rig is stopped after each. */
export function useQuickRecovery(): void {
  beforeEach(() =>
    Object.assign(RECOVERY_TIMING, { retryAfterMs: 80, settleEveryMs: 20, reportWithinMs: 20, unknownAfterMs: 40 }),
  );
  afterEach(async () => {
    Object.assign(RECOVERY_TIMING, timing);
    await Promise.all(rigs.splice(0).map((rig) => rig.stop()));
  });
}

/** What a flow of a session start or end does, while the answer of the device is `outcome`. */
export const during = async (
  it: Bench,
  action: string,
  outcome: DeviceActionOutcome,
  behaviour: Behaviour = 'fail-flow',
  args: Run['args'] = {},
) => {
  it.store.attempts.add('attempt');
  it.answer(outcome);
  await it.flow(action, { attemptId: 'attempt', behaviour, args });
  it.answer('confirmed');
};

/** `idleResourceId` null: others still use the resource. */
export const endsAsUsual = async (it: Bench, idleResourceId: number | null = 1) => {
  await it.store.settleEnd('attempt', { despiteFailure: false, idleResourceId });
  it.store.finishAttempt('attempt');
};
