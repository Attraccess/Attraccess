// A step of a session end that no longer fits the device: nothing was sent, and nothing may start without a session.
import type { DeviceDescription } from '@attraccess/plugins-backend-sdk';
import { eventually, quiet } from '../testing/device-flow-rig.test-fixture';
import {
  Bench,
  bench,
  during,
  endsAsUsual,
  lamp,
  text,
  useQuickRecovery,
} from '../testing/device-recovery-bench.test-fixture';

useQuickRecovery();

describe('a session start or end', () => {
  const withOff = (change: (off: DeviceDescription['parts'][number]['actions'][number]) => object | null) => ({
    ...lamp(),
    parts: lamp().parts.map((part) => ({
      ...part,
      actions: part.actions.flatMap((action) => {
        const changed = action.key === 'off' ? change(action) : {};
        return changed ? [{ ...action, ...changed }] : [];
      }),
    })),
  });
  const reason = { key: 'reason', name: text('Reason'), type: 'text' as const, required: true };
  const UNFIT = [
    ['its action needs something new', withOff(() => ({ arguments: [reason] }))],
    ['its action is deleted', withOff(() => null)],
    ['its part is missing', { ...lamp(), parts: lamp().parts.slice(1) }],
    ['the device is gone', null],
  ] as const;
  const change = (it: Bench, changed: DeviceDescription | null) =>
    changed ? it.lamp.devices.set('plug', changed) : it.lamp.devices.delete('plug');

  it.each(UNFIT)('that ends as usual although %s never switches it on again', async (_, changed) => {
    const it = await bench();
    await it.flow('on');
    change(it, changed);
    await during(it, 'off', 'confirmed', 'log-and-continue');
    await endsAsUsual(it);
    // Also at the second return: the first one drops what can be done no longer.
    for (let returns = 0; returns < 2; returns++) {
      await it.powerCut({ on: false });
      await quiet(120);
    }
    it.lamp.devices.set('plug', lamp());
    await it.powerCut({ on: false });
    expect(it.actions).toEqual([]);
  });

  it.each(UNFIT)('that ended as usual although %s switches it off when the step fits again', async (_, changed) => {
    const it = await bench();
    await it.flow('on');
    change(it, changed);
    await during(it, 'off', 'confirmed', 'log-and-continue');
    await endsAsUsual(it);
    it.lamp.devices.set('plug', lamp());
    await it.powerCut({ on: true });
    expect(it.actions).toEqual(['off']);
  });

  it.each(UNFIT)('that stays open although %s leaves what was before', async (_, changed) => {
    const it = await bench();
    await it.flow('on');
    change(it, changed);
    await during(it, 'off', 'confirmed', 'fail-flow');
    await it.store.undoAttempt('attempt');
    expect(await it.remembered()).toEqual([{ part: 'main', action: 'on', delivered: true }]);
    await it.flow('off', { behaviour: 'log-and-continue' });
    expect(await it.remembered()).toEqual([{ part: 'main', action: 'on', delivered: true }]);
  });

  it('that started although a step does not fit leaves what was before', async () => {
    const it = await bench();
    await it.flow('on');
    it.lamp.devices.set('plug', UNFIT[1][1]);
    await during(it, 'off', 'confirmed', 'log-and-continue');
    it.store.finishAttempt('attempt');
    await it.powerCut({ on: false });
    expect(it.actions).toEqual(['on']);
  });

  it('that ends as usual counts what a later step switched, not one before it that does not fit', async () => {
    const it = await bench();
    await it.flow('on');
    it.lamp.devices.set('plug', UNFIT[1][1]);
    await during(it, 'off', 'confirmed', 'log-and-continue');
    await it.flow('on', { attemptId: 'attempt' });
    await endsAsUsual(it);
    await it.powerCut({ on: false });
    expect(it.actions).toEqual(['on']);
  });

  it('that ends as usual with a step that does not fit writes nothing down when nothing was remembered', async () => {
    const it = await bench();
    it.lamp.devices.set('plug', UNFIT[1][1]);
    await during(it, 'off', 'confirmed', 'log-and-continue');
    expect(it.store.rows).toEqual([]);
  });

  it('that ends as usual although a brightness does not fit any more does not switch the lamp on again', async () => {
    const it = await bench();
    await it.flow('dim', { args: { level: 80 } });
    await during(it, 'dim', 'confirmed', 'log-and-continue', { level: 500 });
    await endsAsUsual(it);
    await it.powerCut({ on: false, level: 0 });
    expect(it.actions).toEqual([]);
  });

  it('that ends while others use the resource leaves "on" for them although a step does not fit', async () => {
    for (const despiteFailure of [false, true]) {
      const it = await bench();
      await it.flow('on');
      it.lamp.devices.set('plug', UNFIT[1][1]);
      await during(it, 'off', 'confirmed', 'log-and-continue');
      await it.store.settleEnd('attempt', { despiteFailure, idleResourceId: null });
      it.store.finishAttempt('attempt');
      await it.powerCut({ on: false });
      expect(it.actions).toEqual(['on']);
    }
  });

  it('that ends as usual leaves what a flow of another resource switched on', async () => {
    const it = await bench();
    await it.flow('on', { resourceId: 2 });
    it.lamp.devices.set('plug', UNFIT[1][1]);
    await during(it, 'off', 'confirmed', 'log-and-continue');
    await endsAsUsual(it);
    await it.powerCut({ on: false });
    expect(it.actions).toEqual(['on']);
  });

  it.each([false, true])(
    'that ends (despite a failure: %s) counts no refused or unknown "on"',
    async (despiteFailure) => {
      for (const isDeleted of [false, true]) {
        const it = await bench();
        await it.flow('off');
        if (isDeleted) it.lamp.devices.set('plug', { ...lamp(), parts: lamp().parts.slice(1) });
        await during(it, 'on', 'rejected', 'log-and-continue');
        await it.store.settleEnd('attempt', { despiteFailure, idleResourceId: 1 });
        it.store.finishAttempt('attempt');
        it.lamp.devices.set('plug', lamp());
        await it.powerCut({ on: true });
        expect(it.actions).toEqual(['off']);
      }
    },
  );

  it('that could not reach the device to do a deleted action never switches it on again', async () => {
    const before = await bench();
    await before.flow('on');
    await before.rig.stop();
    const it = await new Bench(before.store).start({ offer: false });
    await during(it, 'off', 'confirmed', 'log-and-continue');
    await endsAsUsual(it);
    it.lamp.devices.set('plug', UNFIT[1][1]);
    it.lamp.set('on', false);
    it.rig.offer('fake', it.lamp);
    await quiet(200);
    expect(it.actions).toEqual([]);
  });

  it('that ends only after the device returned without the action never switches it on again', async () => {
    const before = await bench();
    await before.flow('on');
    await before.rig.stop();
    const it = await new Bench(before.store).start({ offer: false });
    await during(it, 'off', 'confirmed', 'log-and-continue');
    it.lamp.devices.set('plug', UNFIT[1][1]);
    it.lamp.set('on', false);
    it.rig.offer('fake', it.lamp);
    await quiet(200);
    await endsAsUsual(it);
    await it.powerCut({ on: false });
    await quiet(120);
    expect(it.actions).toEqual([]);
  });

  it('that starts with a step whose action is missing holds nothing back in the running session', async () => {
    const it = await new Bench().start({ offer: false });
    await during(it, 'on', 'confirmed', 'log-and-continue');
    await it.flow('relay', { attemptId: 'attempt', args: { value: true } });
    it.store.finishAttempt('attempt');
    const { parts } = lamp();
    const noRelay = parts.map((part) => ({ ...part, actions: part.actions.filter(({ key }) => key !== 'relay') }));
    it.lamp.devices.set('plug', { ...lamp(), parts: noRelay });
    it.rig.offer('fake', it.lamp);
    await quiet(200);
    expect(it.actions).toEqual(['on']);
  });

  it('that is undone while the action of its step is missing brings back what was before', async () => {
    const it = await bench();
    await it.flow('on');
    await during(it, 'off', 'confirmed', 'log-and-continue');
    it.lamp.devices.set('plug', UNFIT[1][1]);
    await it.powerCut({ on: false });
    await quiet(200);
    expect(it.actions).toEqual([]);
    await it.store.undoAttempt('attempt');
    await eventually(() => expect(it.actions).toEqual(['on']));
  });

  it('that ends as usual after the device refused to go dark switches it off and sets no brightness', async () => {
    const it = await bench();
    const noOff = UNFIT[1][1];
    it.lamp.devices.set('plug', noOff);
    await it.flow('dim', { args: { level: 50 } });
    await during(it, 'dim', 'rejected', 'log-and-continue', { level: 0 });
    await endsAsUsual(it);
    await it.powerCut({ on: true, level: 50 });
    expect(it.told.map(({ action, args }) => [action, args])).toEqual([['dim', { level: 0 }]]);
  });

  it('that ends although a later step failed does not switch on again what its own flow switched on', async () => {
    const it = await bench();
    await during(it, 'on', 'confirmed');
    await during(it, 'off', 'confirmed', 'fail-flow');
    await it.flow('on', { attemptId: 'attempt', parts: ['second'] });
    await it.store.settleEnd('attempt', { despiteFailure: true, idleResourceId: 1 });
    it.store.finishAttempt('attempt');
    await it.powerCut({ on: true });
    expect(it.actions).toEqual(['off']);
  });
});
