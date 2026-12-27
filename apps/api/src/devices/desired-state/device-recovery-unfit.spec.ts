// A step of a session end that no longer fits the device: nothing was sent, and nothing may start without a session.
import type { DeviceDescription } from '@attraccess/plugins-backend-sdk';
import { quiet } from '../testing/device-flow-rig.test-fixture';
import {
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
  ] as const;

  it.each(UNFIT)('that ends as usual although %s never switches it on again', async (_, changed) => {
    const it = await bench();
    await it.flow('on');
    it.lamp.devices.set('plug', changed);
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
    it.lamp.devices.set('plug', changed);
    await during(it, 'off', 'confirmed', 'log-and-continue');
    await endsAsUsual(it);
    it.lamp.devices.set('plug', lamp());
    await it.powerCut({ on: true });
    expect(it.actions).toEqual(['off']);
  });

  it.each(UNFIT)('that stays open although %s leaves what was before', async (_, changed) => {
    const it = await bench();
    await it.flow('on');
    it.lamp.devices.set('plug', changed);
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
});
