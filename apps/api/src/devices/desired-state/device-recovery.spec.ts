import { ResourceFlowNodeType } from '@attraccess/application-models';
import {
  deviceReading,
  unavailableReading,
  type DeviceAction,
  type DeviceActionOutcome,
  type DeviceDescription,
} from '@attraccess/plugins-backend-sdk';
import { DeviceControlExecutor } from '../../resources/flows/node-executors/device-control.executor';
import type { NodeExecutionContext } from '../../resources/flows/node-executors/node-executor.interface';
import { DeviceFlowRig, eventually, InMemoryEvaluationLock, quiet } from '../testing/device-flow-rig.test-fixture';
import { InMemoryDesiredStateStore, InMemoryTurnLock } from '../testing/desired-state-store.test-fixture';
import { FakeDeviceProvider } from '../testing/fake-device-provider.test-fixture';
import { RECOVERY_TIMING } from './device-restore.service';

const text = (value: string) => ({ en: value, de: value });
const quick = { timeoutSeconds: 1, confirms: true };

/** A lamp on two parts: a switch, a brightness and a relay nobody can ask; and actions that must never be repeated. */
const lamp = (): DeviceDescription => ({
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

type Behaviour = 'fail-flow' | 'failure-output' | 'log-and-continue';
type Run = {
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
class Bench {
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
  async flow(action: string, { parts = ['main'], args = {}, behaviour, attemptId, ...about }: Run = {}) {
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

const bench = (...given: ConstructorParameters<typeof Bench>) => new Bench(...given).start();

beforeEach(() =>
  Object.assign(RECOVERY_TIMING, { retryAfterMs: 80, settleEveryMs: 20, reportWithinMs: 20, unknownAfterMs: 40 }),
);
afterEach(async () => {
  Object.assign(RECOVERY_TIMING, timing);
  await Promise.all(rigs.splice(0).map((rig) => rig.stop()));
});

describe('a device that returns', () => {
  it('is switched off once when its session ended, without anybody acting', async () => {
    const it = await bench();
    await it.flow('on');
    await it.flow('off');
    await it.powerCut({ on: true });
    expect(it.told).toEqual([{ part: 'main', action: 'off', args: {}, origin: 'restore' }]);
    expect(it.rig.audited).toEqual([
      expect.objectContaining({
        action: 'device.state_restored',
        actor: { id: null, authenticationMethod: null },
        details: expect.objectContaining({ partKey: 'main', actionName: 'Off', actionOutcome: 'confirmed' }),
      }),
    ]);
    const { lastRestore } = await it.store.interruption({ provider: 'fake', deviceId: 'plug' });
    expect(lastRestore?.results).toEqual([{ part: 'main', action: 'off', outcome: 'confirmed' }]);
  });

  it.each([
    ['restore', ['on']],
    ['off', []],
    ['none', []],
  ] as const)('during a running session, with "%s", is told %j', async (mode, told) => {
    const it = await bench();
    await it.flow('on');
    await it.store.saveMode({ provider: 'fake', deviceId: 'plug' }, mode);
    await it.powerCut({ on: false });
    expect(it.actions).toEqual(told);
    // It stays remembered: the setting counts from the next interruption on.
    expect(await it.remembered()).toHaveLength(1);
  });

  it.each([
    ['restore', ['off']],
    ['off', ['off']],
    ['none', []],
  ] as const)('after its session ended, with "%s", is told %j', async (mode, told) => {
    const it = await bench();
    await it.flow('off');
    await it.store.saveMode({ provider: 'fake', deviceId: 'plug' }, mode);
    await it.powerCut({ on: true });
    expect(it.actions).toEqual(told);
  });

  it('is told nothing when it is as remembered', async () => {
    const it = await bench();
    await it.flow('on');
    await it.powerCut({ on: true });
    expect(it.actions).toEqual([]);
    expect(it.rig.audited).toEqual([]);
  });

  it('is asked, so what was known from before the interruption does not count', async () => {
    const it = await bench();
    it.lamp.set('on', false);
    await it.flow('off');
    // What was pushed before still says off; the device itself says on.
    it.lamp.readAnswer = async () => deviceReading(true, { observedAt: new Date().toISOString() });
    await it.powerCut();
    expect(it.actions).toEqual(['off']);
  });

  it('is told when it does not say how it is', async () => {
    const it = await bench();
    await it.flow('off');
    it.lamp.readAnswer = async () => unavailableReading('timeout');
    await it.powerCut();
    expect(it.actions).toEqual(['off']);
  });

  it('is told when only an old report says it is as remembered, and left alone when a new one does', async () => {
    const it = await bench();
    it.lamp.set('relay', false);
    await it.flow('relay', { args: { value: false } });
    await quiet(5);
    await it.powerCut();
    expect(it.actions).toEqual(['relay']);
    it.lamp.executed.length = 0;
    it.lamp.health('unreachable');
    await quiet(5);
    it.lamp.health('reachable');
    it.lamp.set('relay', false);
    await quiet(60);
    expect(it.actions).toEqual([]);
  });

  it.each(['stale', 'faulted', 'unreachable'] as const)('counts as returned after it was %s', async (state) => {
    const it = await bench();
    await it.flow('off');
    it.lamp.set('on', true);
    it.lamp.health(state);
    it.lamp.health('reachable');
    await quiet();
    expect(it.actions).toEqual(['off']);
  });

  it('counts as returned when its server or sidecar is heard again, but not when it wakes up', async () => {
    const it = await bench();
    await it.flow('off');
    it.lamp.set('on', true);
    it.lamp.health('sleeping');
    it.lamp.health('reachable');
    await quiet();
    expect(it.actions).toEqual([]);
    it.lamp.disconnect();
    it.lamp.reconnect();
    await quiet();
    expect(it.actions).toEqual(['off']);
  });

  it('counts as returned with its server when nobody can ever tell how it is', async () => {
    const it = await bench();
    await it.flow('off');
    it.lamp.set('on', true);
    it.lamp.disconnect();
    it.lamp.devices.set('plug', { ...lamp(), health: { state: 'unknown', reason: null, since: null } });
    it.lamp.reconnect();
    await quiet(100);
    expect(it.actions).toEqual(['off']);
  });

  it('is restored from what is stored after Attraccess and the device both restarted', async () => {
    const before = await bench();
    await before.flow('off');
    await before.rig.stop();
    const it = new Bench(before.store);
    it.lamp.set('on', true);
    await it.start();
    await eventually(() => expect(it.actions).toEqual(['off']));
  });

  it('is restored when its plugin starts later than Attraccess', async () => {
    const before = await bench();
    await before.flow('off');
    await before.rig.stop();
    const it = await new Bench(before.store).start({ offer: false });
    it.lamp.set('on', true);
    it.rig.offer('fake', it.lamp);
    await eventually(() => expect(it.actions).toEqual(['off']));
  });

  it('has its parts and its independent states restored separately', async () => {
    const it = await bench();
    await it.flow('dim', { args: { level: 40 } });
    await it.flow('off', { parts: ['second'] });
    it.lamp.set('on', true, { part: 'second' });
    await it.powerCut({ on: true, level: 90 });
    expect([...it.actions].sort()).toEqual(['dim', 'second/off']);
  });

  it('is not switched on by a brightness that was set before it was switched off', async () => {
    const it = await bench();
    await it.flow('dim', { args: { level: 40 } });
    await it.flow('off');
    await it.powerCut({ on: true, level: 90 });
    expect(it.actions).toEqual(['off']);
  });

  it('with "only switch off" is told nothing about its brightness, but level 0 is off', async () => {
    const it = await bench();
    await it.store.saveMode({ provider: 'fake', deviceId: 'plug' }, 'off');
    await it.flow('dim', { args: { level: 40 } });
    await it.powerCut({ on: false, level: 90 });
    expect(it.actions).toEqual([]);
    await it.flow('dim', { args: { level: 0 } });
    await it.powerCut({ on: true, level: 90 });
    expect(it.actions).toEqual(['dim']);
  });

  it('is never told to toggle or unlock again, nor anything by a plugin that does not know `sets`', async () => {
    const it = await bench();
    await it.flow('toggle');
    await it.flow('unlock');
    expect(await it.remembered()).toEqual([]);
    const old = lamp();
    const actions = old.parts[0].actions.map(({ sets: _sets, ...action }): DeviceAction => action);
    const older = await bench(undefined, undefined, undefined, { ...old, parts: [{ ...old.parts[0], actions }] });
    await older.flow('on');
    await older.powerCut({ on: false });
    expect(older.actions).toEqual([]);
  });
});

describe('a door', () => {
  it('that a flow unlocked or opened is never opened again, nor locked behind somebody', async () => {
    const it = await bench();
    await it.flow('off');
    await it.flow('on', { opensDoor: true });
    await it.powerCut({ on: false });
    expect(it.actions).toEqual([]);
    await it.flow('off');
    await it.powerCut({ on: true });
    expect(it.actions).toEqual(['off']);
  });

  it('that could not be opened is as it was before', async () => {
    const it = await bench();
    await it.flow('off');
    it.answer('unreachable');
    await it.flow('on', { opensDoor: true, behaviour: 'log-and-continue' });
    it.answer('confirmed');
    await it.powerCut({ on: true });
    expect(it.actions).toEqual(['off']);
  });
});

describe('a restore that fails', () => {
  it('at the database is tried again', async () => {
    const it = await bench();
    await it.flow('off');
    const entries = it.store.entries.bind(it.store);
    it.store.entries = async () => {
      throw new Error('the database is starting');
    };
    await it.powerCut({ on: true });
    expect(it.actions).toEqual([]);
    it.store.entries = entries;
    await quiet(100);
    expect(it.actions).toEqual(['off']);
  });

  it('at noting what came of it goes on with the other parts', async () => {
    const it = await bench();
    await it.flow('off', { parts: ['main', 'second'] });
    it.lamp.set('on', true, { part: 'second' });
    it.store.saveLastRestore = async () => {
      throw new Error('no database');
    };
    await it.powerCut({ on: true });
    expect(it.actions).toEqual(['off', 'second/off']);
  });

  it('at one part is repeated for that part only', async () => {
    const it = await bench();
    await it.flow('off', { parts: ['main', 'second'] });
    it.lamp.set('on', true, { part: 'second' });
    it.lamp.answer = async ({ part }) => ({ outcome: part === 'main' ? 'unreachable' : 'confirmed' });
    await it.powerCut({ on: true });
    expect(it.actions).toEqual(['off', 'second/off']);
    // What was never sent is no entry.
    expect(it.rig.audited.map(({ details }) => details?.partKey)).toEqual(['second']);
    await quiet(100);
    expect(it.actions).toEqual(['off', 'second/off', 'off']);
  });

  it('only in saying so is not repeated, and is shown as done', async () => {
    const it = await bench();
    await it.flow('off');
    it.answer('unconfirmed');
    await it.powerCut({ on: true });
    expect(it.rig.audited).toEqual([expect.objectContaining({ outcome: 'failed' })]);
    it.lamp.set('on', false);
    await quiet(100);
    expect(it.actions).toEqual(['off']);
    const { lastRestore } = await it.store.interruption({ provider: 'fake', deviceId: 'plug' });
    expect(lastRestore?.results).toEqual([{ part: 'main', action: 'off', outcome: 'confirmed' }]);
  });

  it('is not repeated once somebody chose "do nothing"', async () => {
    const it = await bench();
    await it.flow('off');
    it.answer('unreachable');
    await it.powerCut({ on: true });
    await it.store.saveMode({ provider: 'fake', deviceId: 'plug' }, 'none');
    await quiet(120);
    expect(it.actions).toEqual(['off']);
  });

  it('to end keeps flows from the device only for a while', async () => {
    Object.assign(RECOVERY_TIMING, { actionWithinMs: 40 });
    const it = await bench();
    await it.flow('off');
    it.lamp.devices.set('plug', {
      ...lamp(),
      parts: lamp().parts.map((part) => ({
        ...part,
        actions: part.actions.map((action) => ({ ...action, timeoutSeconds: null })),
      })),
    });
    it.lamp.answer = () => new Promise(() => undefined);
    await it.powerCut({ on: true });
    it.answer('confirmed');
    expect(await it.flow('on')).toBe(false);
    expect((await it.remembered()).at(-1)).toMatchObject({ action: 'on' });
  });

  it.each(['unreachable', 'unconfirmed'] as const)(
    'with %s is tried once more, then not until it returns again',
    async (outcome) => {
      const it = await bench();
      await it.flow('off');
      it.answer(outcome);
      await it.powerCut({ on: true });
      expect(it.actions).toEqual(['off']);
      await quiet(100);
      expect(it.actions).toEqual(['off', 'off']);
      await quiet(200);
      await it.rig.recovery.refresh();
      await quiet();
      expect(it.actions).toHaveLength(2);
      it.answer('confirmed');
      await it.powerCut({ on: true });
      expect(it.actions).toHaveLength(3);
    },
  );

  it('is tried again as soon as a device that nobody could judge for a while says that it is there', async () => {
    Object.assign(RECOVERY_TIMING, { retryAfterMs: 10_000 });
    const it = await bench();
    await it.flow('off');
    it.answer('unreachable');
    it.lamp.health('unreachable');
    await quiet(5);
    it.lamp.set('on', true);
    // As while the runtime of a controller is replaced: it is heard, and takes no commands.
    it.lamp.health('unknown');
    await quiet(80);
    expect(it.actions).toEqual(['off']);
    it.answer('confirmed');
    it.lamp.health('reachable');
    await quiet(60);
    expect(it.actions).toEqual(['off', 'off']);
    it.lamp.health('unknown');
    it.lamp.health('reachable');
    await quiet(60);
    expect(it.actions).toHaveLength(2);
  });

  it('is not repeated when the device says no', async () => {
    const it = await bench();
    await it.flow('off');
    it.answer('rejected');
    await it.powerCut({ on: true });
    await quiet(150);
    expect(it.actions).toEqual(['off']);
    expect(it.rig.audited).toEqual([expect.objectContaining({ outcome: 'failed' })]);
  });
});

describe('what a flow action leaves behind', () => {
  it.each(['confirmed', 'sent', 'unconfirmed'] as const)('counts when it was %s', async (outcome) => {
    const it = await bench();
    await it.flow('on');
    it.answer(outcome);
    await it.flow('off', { behaviour: 'log-and-continue' });
    expect(await it.remembered()).toEqual([{ part: 'main', action: 'off', delivered: true }]);
  });

  it.each(['rejected', 'refused'] as const)('is what was before when it was %s', async (outcome) => {
    const it = await bench();
    await it.flow('on');
    it.answer(outcome);
    await it.flow('off', { behaviour: 'log-and-continue' });
    expect(await it.remembered()).toEqual([{ part: 'main', action: 'on', delivered: true }]);
  });

  it.each(['log-and-continue', 'failure-output'] as const)(
    'counts when the device was unreachable and the node says "%s"',
    async (behaviour) => {
      const it = await bench();
      it.answer('unreachable');
      await it.flow('on', { behaviour });
      expect(await it.remembered()).toEqual([{ part: 'main', action: 'on', delivered: false }]);
    },
  );

  it('is only "off" when the device was unreachable and the flow failed', async () => {
    const it = await bench();
    it.answer('unreachable');
    await it.flow('on', { behaviour: 'fail-flow' });
    expect(await it.remembered()).toEqual([]);
    await it.flow('off', { behaviour: 'fail-flow' });
    expect(await it.remembered()).toEqual([{ part: 'main', action: 'off', delivered: false }]);
  });

  it('is told once more when the device was there all the time', async () => {
    const it = await bench();
    await it.flow('on');
    it.lamp.set('on', true);
    it.answer('unreachable');
    await it.flow('off', { behaviour: 'log-and-continue' });
    it.answer('confirmed');
    await eventually(() => expect(it.actions).toEqual(['off']));
    await eventually(async () =>
      expect(await it.remembered()).toEqual([{ part: 'main', action: 'off', delivered: true }]),
    );
  });

  it('is not repeated right away when it reached the device', async () => {
    const it = await bench();
    await it.flow('relay', { args: { value: true } });
    await quiet(60);
    expect(it.actions).toEqual([]);
  });

  it('counts although nobody could look the device up, once it is back', async () => {
    const it = await bench();
    await it.flow('on');
    it.lamp.disconnect();
    await it.flow('off', { behaviour: 'log-and-continue' });
    it.lamp.set('on', true);
    it.lamp.reconnect();
    await quiet(60);
    expect(it.actions).toEqual(['off']);
  });

  it('is only "off" when nobody could look the device up and the flow failed', async () => {
    const it = await bench();
    await it.flow('off');
    it.lamp.disconnect();
    await it.flow('on', { behaviour: 'fail-flow' });
    it.lamp.set('on', true);
    it.lamp.reconnect();
    await quiet(60);
    expect(it.actions).toEqual(['off']);
  });

  it('is nothing for a test on the device page or in the editor', async () => {
    const it = await bench();
    await it.flow('off');
    await it.flow('on', { isTestRun: true });
    await it.rig.controls.execute(
      { provider: 'fake', deviceId: 'plug' },
      ['main'],
      'on',
      {},
      {
        origin: 'test',
        correlationId: null,
        flow: null,
      },
    );
    expect(await it.remembered()).toEqual([{ part: 'main', action: 'off', delivered: true }]);
  });
});

describe('a session start or end', () => {
  const during = async (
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
  const endsAsUsual = async (it: Bench) => {
    await it.store.settleEnd('attempt');
    it.store.finishAttempt('attempt');
  };

  it.each(['confirmed', 'unconfirmed', 'unreachable', 'rejected'] as const)(
    'that comes to nothing brings back what was before (%s)',
    async (outcome) => {
      const it = await bench();
      await it.flow('off');
      await during(it, 'on', outcome);
      await it.store.undoAttempt('attempt');
      await it.powerCut({ on: true });
      expect(it.actions).toEqual(['off']);
    },
  );

  it('that comes to nothing leaves what another flow set meanwhile', async () => {
    const it = await bench();
    await it.flow('on');
    await during(it, 'on', 'confirmed');
    await it.flow('off');
    await it.store.undoAttempt('attempt');
    expect(await it.remembered()).toEqual([{ part: 'main', action: 'off', delivered: true }]);
  });

  it('that comes to nothing after another one did brings back what was before both', async () => {
    const it = await bench();
    await it.flow('off');
    await during(it, 'on', 'confirmed');
    it.store.attempts.add('other');
    await it.flow('on', { attemptId: 'other' });
    await it.store.undoAttempt('attempt');
    await it.store.undoAttempt('other');
    expect(await it.remembered()).toEqual([{ part: 'main', action: 'off', delivered: true }]);
  });

  it.each(['unreachable', 'rejected', 'refused'] as const)(
    'that ends although the device failed (%s) switches it off when it returns',
    async (outcome) => {
      const it = await bench();
      await it.flow('on');
      await during(it, 'off', outcome);
      await it.store.settleFailedEnd('attempt', null);
      it.store.finishAttempt('attempt');
      await it.powerCut({ on: true });
      expect(it.actions).toEqual(['off']);
    },
  );

  it.each([
    ['rejected', 'log-and-continue'],
    ['refused', 'log-and-continue'],
    ['rejected', 'failure-output'],
  ] as const)('that ends as usual after the device said no (%s, "%s") switches it off', async (outcome, behaviour) => {
    const it = await bench();
    await it.flow('on');
    await during(it, 'off', outcome, behaviour);
    await endsAsUsual(it);
    expect(await it.remembered()).toContainEqual({ part: 'main', action: 'off', delivered: false });
    await it.powerCut({ on: true });
    expect(it.actions).toEqual(['off']);
  });

  it('that ends as usual after the device said no tells it once more, not again and again', async () => {
    const it = await bench();
    await it.flow('on');
    it.lamp.set('on', true);
    await during(it, 'off', 'rejected', 'log-and-continue');
    await endsAsUsual(it);
    it.answer('rejected');
    await it.rig.recovery.refresh();
    await eventually(() => expect(it.actions).toEqual(['off']));
    await quiet(120);
    await it.rig.recovery.refresh();
    await quiet(60);
    expect(it.actions).toEqual(['off']);
    // It still counts at the next interruption.
    await it.powerCut({ on: true });
    expect(it.actions).toEqual(['off', 'off']);
  });

  it.each([
    ['on', {}],
    ['dim', { level: 50 }],
  ])('that ends as usual leaves what was before when the device refused "%s"', async (action, args) => {
    const it = await bench();
    await it.flow('off');
    await during(it, action, 'rejected', 'log-and-continue', args);
    await endsAsUsual(it);
    expect(await it.remembered()).toEqual([{ part: 'main', action: 'off', delivered: true }]);
    await it.powerCut({ on: true });
    expect(it.actions).toEqual(['off']);
  });

  it('that ends as usual counts what a later step switched, not what was refused before it', async () => {
    const it = await bench();
    await during(it, 'off', 'rejected', 'log-and-continue');
    await it.flow('on', { attemptId: 'attempt' });
    await endsAsUsual(it);
    await it.powerCut({ on: false });
    expect(it.actions).toEqual(['on']);
  });

  it('that the device refused holds back what was before, and switches it off once the session ended', async () => {
    const it = await bench();
    await it.flow('on');
    await during(it, 'off', 'rejected');
    // It is back before the end is written down: the meter is still being read.
    await it.powerCut({ on: false });
    it.lamp.set('on', true);
    await quiet(40);
    expect(it.actions).toEqual([]);
    await it.store.settleFailedEnd('attempt', null);
    it.store.finishAttempt('attempt');
    await eventually(() => expect(it.actions).toEqual(['off']));
  });

  it('that the device refused at the start leaves what was before, once the start failed', async () => {
    const it = await bench();
    await it.flow('off');
    await during(it, 'on', 'rejected');
    await it.powerCut({ on: true });
    expect(it.actions).toEqual([]);
    await it.store.undoAttempt('attempt');
    await eventually(() => expect(it.actions).toEqual(['off']));
  });

  it('wins over a restore: nothing is sent until it is over', async () => {
    const it = await bench();
    await it.flow('off');
    await during(it, 'on', 'unreachable');
    await it.powerCut({ on: false });
    expect(it.actions).toEqual([]);
    it.store.finishAttempt('attempt');
    await quiet(60);
    expect(it.actions).toEqual(['on']);
  });

  /** The power returns while a flow is telling the lamp something, and the lamp takes its time to answer. */
  const returnsDuring = async (it: Bench, action: string, run: Run = {}) => {
    const log: string[] = [];
    let finish: () => void = () => undefined;
    it.lamp.answer = ({ origin, action: told }) => {
      log.push(`${origin}:${told}`);
      return new Promise((resolve) => {
        finish = () => resolve({ outcome: 'confirmed' });
        if (origin === 'restore') finish();
      });
    };
    const running = it.flow(action, run);
    await quiet(10);
    await it.powerCut({ on: true });
    expect(log).toEqual([`flow:${action}`]);
    finish();
    await running;
    return log;
  };

  it('that switches while a restore waits for its turn is not undone by it', async () => {
    const it = await bench();
    await it.flow('off');
    const log = await returnsDuring(it, 'on');
    await quiet(80);
    expect(log).toEqual(['flow:on']);
  });

  it('is waited for also when it sets nothing, and then the restore is done', async () => {
    const it = await bench();
    await it.flow('off');
    const log = await returnsDuring(it, 'unlock');
    await eventually(() => expect(log).toEqual(['flow:unlock', 'restore:off']));
  });

  it('that overtakes a restore and comes to nothing leaves the restore to be done', async () => {
    const it = await bench();
    await it.flow('off');
    it.store.attempts.add('attempt');
    const log = await returnsDuring(it, 'on', { attemptId: 'attempt' });
    await quiet(60);
    expect(log).toEqual(['flow:on']);
    await it.store.undoAttempt('attempt');
    await eventually(() => expect(log).toEqual(['flow:on', 'restore:off']));
  });

  it('that ended although a device failed switches nothing on that its flow did not come to', async () => {
    const it = await bench();
    await it.flow('on', { resourceId: 1 });
    await it.flow('dim', { parts: ['second'], args: { level: 0 }, resourceId: 1 });
    it.store.attempts.add('attempt');
    await it.store.settleFailedEnd('attempt', 1);
    it.lamp.set('on', true, { part: 'second' });
    await it.powerCut({ on: false });
    expect(it.actions).toEqual(['second/dim']);
  });

  it('that ended although a device failed does not bring back what another flow set before it', async () => {
    const it = await bench();
    await it.flow('dim', { args: { level: 50 } });
    await it.flow('off');
    await it.flow('on', { resourceId: 1 });
    it.store.attempts.add('attempt');
    await it.store.settleFailedEnd('attempt', 1);
    await it.powerCut({ on: false, level: 10 });
    expect(it.actions).toEqual([]);
  });

  it('does not wait for a restore that is waiting for the device to say how it is', async () => {
    Object.assign(RECOVERY_TIMING, { reportWithinMs: 500 });
    const it = await bench();
    await it.flow('relay', { args: { value: false } });
    await it.powerCut();
    const start = Date.now();
    await it.flow('relay', { args: { value: true } });
    expect(Date.now() - start).toBeLessThan(400);
    await quiet(600);
    // The restore of "off" is out of date by then.
    expect(it.actions).toEqual([]);
  });
});

describe('a device whose first state a flow just set', () => {
  it('has not returned, however long the lock of its provider takes', async () => {
    const lock = new InMemoryEvaluationLock();
    const take = lock.tryAcquire.bind(lock);
    lock.tryAcquire = async (...given) => {
      await quiet(60);
      return take(...given);
    };
    const it = await bench(undefined, lock);
    await it.flow('on');
    // As when the same session start switches a second device.
    await it.rig.recovery.refresh();
    await quiet(150);
    expect(it.actions).toEqual([]);
    await it.powerCut({ on: false });
    expect(it.actions).toEqual(['on']);
  });
});

describe('two instances', () => {
  const pair = async () => {
    const lock = new InMemoryEvaluationLock();
    const [store, turns] = [new InMemoryDesiredStateStore(), new InMemoryTurnLock()];
    const [first, second] = [await bench(store, lock, turns), await bench(store, lock, turns)];
    await first.flow('off');
    await second.rig.recovery.refresh();
    return { lock, first, second };
  };

  it('restore nothing on the one that lost the lock while it asked the device', async () => {
    const { lock, first } = await pair();
    first.lamp.readAnswer = async () => {
      await quiet(20);
      lock.lose('fake');
      return deviceReading(true, { observedAt: new Date().toISOString() });
    };
    await first.powerCut({ on: true });
    expect(first.actions).toEqual([]);
  });

  it('restore a device that is there but wrong when the other one takes over', async () => {
    const { first, second } = await pair();
    second.lamp.set('on', true);
    await first.rig.stop();
    second.rig.evaluator.want(new Set(['fake']), 'recovery');
    await eventually(() => expect(second.actions).toEqual(['off']));
  });

  it('wait for a flow that the other one runs', async () => {
    const { first, second } = await pair();
    let finish: () => void = () => undefined;
    second.lamp.answer = () => new Promise((resolve) => (finish = () => resolve({ outcome: 'confirmed' })));
    const running = second.flow('on');
    await quiet(10);
    await first.powerCut({ on: true });
    expect(first.actions).toEqual([]);
    finish();
    await running;
    await quiet(150);
    expect(first.actions).toEqual([]);
  });

  it('restore once, also after the lock changed hands', async () => {
    const [store, lock, turns] = [
      new InMemoryDesiredStateStore(),
      new InMemoryEvaluationLock(),
      new InMemoryTurnLock(),
    ];
    const first = await bench(store, lock, turns);
    const second = await bench(store, lock, turns);
    await first.flow('off');
    await second.rig.recovery.refresh();
    for (const one of [first, second]) one.lamp.set('on', true);
    await Promise.all([first.powerCut({ on: true }), second.powerCut({ on: true })]);
    expect([...first.actions, ...second.actions]).toEqual(['off']);

    const holder = first.actions.length > 0 ? first : second;
    const other = holder === first ? second : first;
    for (const one of [first, second]) {
      one.lamp.set('on', false);
      one.lamp.executed.length = 0;
      one.lamp.health('unreachable');
    }
    await holder.rig.stop();
    other.rig.evaluator.want(new Set(['fake']), 'recovery');
    await quiet();
    await other.powerCut({ on: true });
    expect([...first.actions, ...second.actions]).toEqual(['off']);
  });
});

describe('what is watched', () => {
  it('includes how the device is, without any trigger', async () => {
    const it = await bench();
    await it.flow('off');
    expect([...it.lamp.healthFocus]).toEqual(['plug']);
    expect(it.rig.started).toEqual([]);
  });
});

describe('what is remembered is forgotten', () => {
  const forgotten = async (change: (it: Bench) => Promise<void> | void) => {
    const it = await bench();
    await it.flow('off');
    await change(it);
    await it.rig.recovery.refresh();
    await quiet();
    return it.store.rows.length === 0;
  };

  it.each<[string, (it: Bench) => Promise<void> | void]>([
    ['its flow is switched off', (it) => void it.rig.switchedOff.add(1)],
    ['its flow or node is deleted', (it) => void it.rig.nodes.splice(0)],
    ['its node controls another part', (it) => void Object.assign(it.rig.nodes[0].data ?? {}, { parts: ['second'] })],
    ['its node controls another device', (it) => void Object.assign(it.rig.nodes[0].data ?? {}, { deviceId: 'new' })],
    ['the device is gone', (it) => it.lamp.forget()],
    ['the device is deleted', (it) => it.store.forget({ provider: 'fake', deviceId: 'plug' })],
  ])('when %s', async (_, change) => {
    expect(await forgotten(change)).toBe(true);
  });

  it.each([
    ['part', (device: DeviceDescription) => ({ ...device, parts: device.parts.slice(1) })],
    [
      'action',
      (device: DeviceDescription) => ({
        ...device,
        parts: device.parts.map((part) => ({ ...part, actions: part.actions.filter(({ key }) => key !== 'off') })),
      }),
    ],
  ])('when its %s no longer exists', async (_, without) => {
    const it = await bench();
    await it.flow('off');
    it.lamp.devices.set('plug', without(lamp()));
    await it.powerCut();
    // It may only be missing for a moment.
    expect(it.store.rows).toHaveLength(1);
    await quiet(100);
    expect(it.actions).toEqual([]);
    expect(it.store.rows).toEqual([]);
  });

  it('but not when its action is only missing for a moment after the return', async () => {
    const it = await bench();
    await it.flow('off');
    it.lamp.devices.set('plug', { ...lamp(), parts: [] });
    await it.powerCut({ on: true });
    expect(it.actions).toEqual([]);
    it.lamp.devices.set('plug', lamp());
    await quiet(100);
    expect(it.actions).toEqual(['off']);
  });

  it('but not while its flow is only being edited', async () => {
    expect(await forgotten((it) => void it.rig.paused.add(1))).toBe(false);
  });
});
