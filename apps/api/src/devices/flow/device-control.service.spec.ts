import { DeviceFlowRig, eventually } from '../testing/device-flow-rig.test-fixture';
import { FakeDeviceProvider } from '../testing/fake-device-provider.test-fixture';
import type { DeviceNodeFailure } from '../errors';
import type { ControlRun } from './device-control.service';

const device = { provider: 'fake', deviceId: 'plug' };
const run: ControlRun = {
  nodeId: 'node',
  runId: 'run',
  compile: (template) => template.replace('{{level}}', '33.4').replace('{{none}}', ''),
};

describe('control device node', () => {
  let fake: FakeDeviceProvider;
  let rig: DeviceFlowRig;

  beforeEach(() => {
    fake = new FakeDeviceProvider();
    rig = new DeviceFlowRig();
    rig.offer('fake', fake);
  });

  afterEach(() => rig.stop());

  const control = (config: object) => rig.controls.control({ ...device, parts: ['main'], ...config }, run);
  const failureOf = (config: object) =>
    control(config).then(
      () => {
        throw new Error('It did not fail.');
      },
      (error: DeviceNodeFailure) => ({ kind: error.kind, result: error.payload?.device, message: error.message }),
    );

  it('does the action once and says what the device answered', async () => {
    fake.answer = async () => ({ outcome: 'confirmed', data: { ok: 1 } });
    await expect(control({ action: 'on' })).resolves.toEqual({
      ...device,
      deviceName: 'Laser plug',
      part: 'main',
      action: 'on',
      outcome: 'confirmed',
      reason: null,
      data: { ok: 1 },
    });
    expect(fake.executed).toHaveLength(1);
    expect(fake.executed[0]).toMatchObject({ origin: 'flow', flow: { runId: 'run', nodeId: 'node' } });
  });

  it('does it again when the run comes back to the node, under a new name', async () => {
    await control({ action: 'on' });
    await control({ action: 'on' });
    const [first, second] = fake.executed;
    expect(second.executionId).not.toBe(first.executionId);
    expect(second.correlationId).toBe(first.correlationId);
  });

  it('sends nothing while the provider cannot talk to its devices, and says why', async () => {
    rig.registry.register('asleep', new FakeDeviceProvider()).setReady(false, { en: 'No licence', de: 'Keine Lizenz' });
    await expect(failureOf({ action: 'on', provider: 'asleep' })).resolves.toMatchObject({
      kind: 'transport-dispatch',
      result: { outcome: 'unreachable', reason: 'No licence' },
    });
    expect(fake.executed).toEqual([]);
  });

  it('fills templates in once, and turns them into the type of the argument', async () => {
    await control({ action: 'dim', arg_level: '{{level}}', arg_note: 'a {{literal}}' });
    expect(fake.executed[0].arguments).toEqual({ level: 33, note: 'a {{literal}}' });
  });

  it.each([
    ['a missing argument', {}],
    ['a template that gives nothing', { arg_level: '{{none}}' }],
    ['a number out of range', { arg_level: 101 }],
    ['no number', { arg_level: 'full' }],
  ])('sends nothing with %s', async (_, args) => {
    await expect(failureOf({ action: 'dim', ...args })).resolves.toMatchObject({
      kind: 'node-failure',
      result: { outcome: 'refused', reason: expect.stringContaining('Level') },
    });
    expect(fake.executed).toEqual([]);
  });

  it.each([
    ['rejected', 'controller-rejection'],
    ['unreachable', 'transport-dispatch'],
    ['unconfirmed', 'acknowledgement-timeout'],
    ['refused', 'node-failure'],
    // This action could have been confirmed.
    ['sent', 'acknowledgement-timeout'],
  ] as const)('fails when the outcome is %s', async (outcome, kind) => {
    fake.answer = async () => ({ outcome, reason: 'because' });
    const failure = await failureOf({ action: 'toggle' });
    expect(failure).toMatchObject({ kind, result: { reason: 'because' }, message: expect.stringContaining('because') });
    expect(fake.executed).toHaveLength(1);
  });

  it.each([
    ['device_faulted', 'The device reports a fault (for example a jammed lock). Clear it at the device first.'],
    ['warp_core_breach', 'Unknown reason (warp_core_breach)'],
  ])('says %s in words and keeps the code for the flow', async (reason, words) => {
    fake.answer = async () => ({ outcome: 'refused', reason });
    const { message, result } = await failureOf({ action: 'on' });
    expect(message).toMatch(/^"Laser plug" /);
    expect(message.endsWith(`: ${words}`)).toBe(true);
    expect(result).toMatchObject({ reason });
  });

  it('is done once an action that nobody can confirm was sent', async () => {
    fake.answer = async () => ({ outcome: 'sent' });
    await expect(control({ action: 'publish' })).resolves.toMatchObject({ outcome: 'sent' });
  });

  it('does not wait longer than the action may take, and never repeats it', async () => {
    fake.answer = () => new Promise(() => undefined);
    await expect(failureOf({ action: 'toggle' })).resolves.toMatchObject({
      result: { outcome: 'unconfirmed', reason: 'timeout' },
    });
    expect(fake.executed).toHaveLength(1);
  });

  it('asks several parts side by side and counts the worst', async () => {
    const open: (() => void)[] = [];
    const reasonText = { en: 'jammed', de: 'klemmt' };
    fake.answer = async ({ part }) => {
      await new Promise<void>((resolve) => open.push(resolve));
      return part === 'main' ? { outcome: 'confirmed' } : { outcome: 'rejected', reason: 'jammed', reasonText };
    };
    const failure = failureOf({ action: 'on', parts: ['main', 'input:0'] });
    await eventually(() => expect(open).toHaveLength(2));
    open.forEach((resolve) => resolve());
    await expect(failure).resolves.toMatchObject({
      result: {
        part: null,
        outcome: 'rejected',
        reason: 'jammed',
        reasonText,
        parts: [
          { part: 'main', outcome: 'confirmed' },
          { part: 'input:0', outcome: 'rejected', reasonText },
        ],
      },
    });
    const [a, b] = fake.executed;
    expect(a.executionId).not.toBe(b.executionId);
    expect(a.correlationId).toBe(b.correlationId);
  });

  it.each([
    ['the device', { deviceId: 'gone' }],
    ['the part', { parts: ['gone'] }],
    ['the action', { action: 'gone' }],
  ])('fails when %s no longer exists', async (_, config) => {
    const failure = await failureOf({ action: 'on', ...config });
    expect(failure).toMatchObject({ kind: 'node-failure', result: { outcome: 'refused' } });
    expect(failure.message).toContain('no longer');
  });

  it('fails without its provider', async () => {
    await expect(failureOf({ action: 'on', provider: 'gone' })).resolves.toMatchObject({
      kind: 'transport-dispatch',
      result: { outcome: 'unreachable', reason: expect.stringContaining('missing') },
    });
  });
});
