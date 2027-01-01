import type { DeviceObserver } from '@attraccess/plugins-backend-sdk';
import { PrinterRig } from '../testing/rig.test-utils';
import { readingOf } from './readings';
import { sameText, offlineSnapshot } from '../drivers/contract';
import { reachable } from '../testing/fake-brand.test-utils';

const observer = () => ({
  snapshot: jest.fn(),
  device: jest.fn(),
  readings: jest.fn(),
  health: jest.fn(),
  event: jest.fn(),
  interrupted: jest.fn(),
});

describe('the printer as a device', () => {
  let rig: PrinterRig;
  beforeEach(async () => {
    rig = await new PrinterRig().start();
  });
  afterEach(() => rig.stop());

  const flush = () => new Promise((resolve) => setTimeout(resolve, 20));

  it('runs each device action once on the printer and refuses what it cannot do', async () => {
    const { id, device } = await rig.addPrinter();
    const run = (action: string, args: Record<string, unknown> = {}, deviceId = String(id), part = 'main') =>
      rig.provider.execute({ deviceId, part, action, arguments: args } as never);

    await expect(run('pause')).resolves.toEqual({ outcome: 'unreachable', reason: 'device_unreachable' });
    device.report({});
    for (const [action, args] of [
      ['pause', {}],
      ['resume', {}],
      ['cancel', {}],
      ['light', { on: true }],
      ['start', { path: '/a.gcode' }],
    ] as const)
      await expect(run(action, args)).resolves.toEqual({ outcome: 'confirmed' });
    expect(device.commands).toEqual([
      { type: 'pause' },
      { type: 'resume' },
      { type: 'cancel' },
      { type: 'light', on: true },
      { type: 'start', path: '/a.gcode' },
    ]);

    await expect(run('start')).resolves.toEqual({ outcome: 'refused', reason: 'unknown_command' });
    await expect(run('pause', {}, String(id), 'other')).resolves.toMatchObject({ reason: 'unknown_command' });
    await expect(run('pause', {}, '999')).resolves.toMatchObject({ reason: 'unknown_device' });
    await expect(run('pause', {}, 'x')).resolves.toMatchObject({ reason: 'unknown_device' });
    device.report({ controllable: false });
    await expect(run('pause')).resolves.toEqual({
      outcome: 'refused',
      reason: 'Allow control.',
    });
  });

  it('says that only its light stays as it was set, never a print', async () => {
    const { id, device } = await rig.addPrinter();
    device.report({});
    const actions = (await rig.provider.describe(String(id)))?.parts.flatMap((part) => part.actions) ?? [];
    expect(actions.map(({ key }) => key)).toEqual(expect.arrayContaining(['start', 'pause', 'resume', 'cancel']));
    expect(actions.flatMap(({ key, sets }) => (sets ? [[key, sets]] : []))).toEqual([
      ['light', [{ state: 'light', argument: 'on' }]],
    ]);
  });

  // The Devices page and flow errors show a reason as it comes, or "Unknown reason (code)" for a code they do not know.
  it('gives a reason Attraccess can show for whatever a driver answers', async () => {
    const { id, device } = await rig.addPrinter();
    device.report({});
    const reasonFor = async (outcome: 'refused' | 'rejected' | 'unreachable', reason: string) => {
      device.result = { outcome, reason };
      const request = { deviceId: String(id), part: 'main', action: 'pause', arguments: {} };
      return (await rig.provider.execute(request as never)).reason ?? null;
    };
    for (const code of ['developer_mode_required', 'busy', 'no_job', 'auth_failed', 'status_409'])
      expect(await reasonFor('refused', code)).toMatch(/^[A-Z].* .*[.]$/);
    // In both languages for the Devices page.
    device.result = { outcome: 'refused', reason: 'busy' };
    const request = { deviceId: String(id), part: 'main', action: 'pause', arguments: {} };
    const { reason, reasonText } = await rig.provider.execute(request as never);
    expect(reasonText?.en).toBe(reason);
    expect(reasonText?.de).toMatch(/Drucker/);
    expect(await reasonFor('refused', 'not_supported')).toBe('unsupported_feature');
    expect(await reasonFor('unreachable', 'closed')).toBe('device_unreachable');
    expect(await reasonFor('rejected', 'rejected')).toBeNull();
    expect(await reasonFor('rejected', 'no space left')).toBe('no space left');
  });

  it('passes on what the printer itself said, in both languages', async () => {
    const { id, device } = await rig.addPrinter();
    device.report({});
    const text = { en: 'The path is wrong.', de: 'Der Pfad ist falsch.' };
    device.result = { outcome: 'rejected', refusal: { code: '0500-4002', text, url: text } };
    const request = { deviceId: String(id), part: 'main', action: 'pause', arguments: {} };
    const { outcome, reason, reasonText } = await rig.provider.execute(request as never);
    expect([outcome, reason]).toEqual(['rejected', reasonText?.en]);
    expect(reasonText?.en).toContain(text.en);
    expect(reasonText?.de).toContain(text.de);
  });

  it('tells an observer about going offline, coming back and new errors', async () => {
    const { id, device } = await rig.addPrinter();
    device.report({});
    await rig.settle(id);
    const seen = observer();
    const observation = rig.provider.observe(String(id), seen as unknown as DeviceObserver);
    await flush();
    expect(seen.snapshot).toHaveBeenCalledTimes(1);

    const fault = { code: 'f1', severity: 'serious' as const, text: sameText('Jam') };
    device.report({ faults: [fault], state: 'error' });
    await flush();
    expect(seen.device).toHaveBeenCalled();
    expect(seen.event).toHaveBeenCalledWith(expect.objectContaining({ event: 'errorRaised' }));

    device.cutOff();
    await flush();
    expect(seen.interrupted).toHaveBeenCalled();
    expect(seen.health).toHaveBeenLastCalledWith(expect.objectContaining({ state: 'unreachable' }));

    device.report(reachable());
    await flush();
    expect(seen.snapshot).toHaveBeenCalledTimes(2);

    await rig.provider.rename(String(id), 'New name');
    await flush();
    await expect(rig.provider.describe(String(id))).resolves.toMatchObject({ name: 'New name' });
    await expect(rig.provider.list()).resolves.toHaveLength(1);
    await rig.provider.remove(String(id));
    await flush();
    expect(seen.device).toHaveBeenLastCalledWith(null);
    observation.release();
    await rig.provider.remove('x');
    await rig.provider.rename('x', 'y');
  });

  it('reads every value, and unknown is unavailable rather than 0', () => {
    const now = new Date('2026-06-01T08:00:00.000Z');
    const counters = { materialGrams: null, printHours: 2 };
    const snapshot = reachable({
      state: 'printing',
      progress: 10,
      remainingSeconds: 90,
      layer: 1,
      totalLayers: 9,
      job: { id: null, fileName: 'a.gcode', filePath: null },
      temperatures: { nozzle: 200, nozzleTarget: null, bed: 60, bedTarget: null, chamber: 30 },
      light: false,
      faults: [{ code: 'x', severity: 'warning', text: sameText('Low') }],
    });
    const read = (key: string) => readingOf(key, snapshot, counters, now);
    for (const key of [
      'state',
      'progress',
      'remaining',
      'finishAt',
      'layer',
      'totalLayers',
      'fileName',
      'nozzle',
      'bed',
      'chamber',
      'light',
      'error',
      'printHours',
    ])
      expect(read(key)).toMatchObject({ observedAt: now.toISOString() });
    expect(read('materialUsed')).not.toHaveProperty('observedAt', now.toISOString());
    const exact = reachable({ temperatures: { ...snapshot.temperatures, nozzle: 19.09375 } });
    expect(readingOf('nozzle', exact, counters, now)).toMatchObject({ value: 19.1 });
    expect(JSON.stringify(read('unknown'))).toContain('not_reported');
    expect(JSON.stringify(readingOf('error', reachable(), counters, now))).toContain('nothing_yet');
    expect(JSON.stringify(readingOf('progress', offlineSnapshot(), counters, now))).toContain('device_unreachable');
    expect(JSON.stringify(readingOf('finishAt', reachable({ remainingSeconds: 5 }), counters, now))).toContain(
      'not_reported',
    );
  });
});
