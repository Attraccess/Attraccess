// The shared semantics of the device nodes need a number, and a PC has none: the same promises with its other states.
import { ResourceFlowNodeType } from '@attraccess/application-models';
import { DeviceFlowRig, eventually, quiet } from '../../devices/testing/device-flow-rig.test-fixture';
import { COMPANION_PROVIDER } from './companion-description';
import { CompanionRig } from './companion-rig.test-fixture';

describe('device nodes with Companion', () => {
  let rig: DeviceFlowRig;
  let pcs: CompanionRig;
  let id: number;
  let app: { provider: string; deviceId: string; part: string; state: string };

  beforeEach(async () => {
    rig = new DeviceFlowRig();
    let deviceId: string;
    ({ rig: pcs, id, deviceId } = await CompanionRig.create(rig.registry));
    app = { provider: COMPANION_PROVIDER, deviceId, part: 'main', state: 'foreground_app' };
  });

  afterEach(async () => {
    await rig.stop();
    pcs.provider.onModuleDestroy();
  });

  const trigger = (type: ResourceFlowNodeType, settings: object) => rig.addNode(type, { ...app, ...settings });
  const changed = (settings: object) => trigger(ResourceFlowNodeType.INPUT_DEVICE_STATE_CHANGED, settings);
  const starts = (node: string, values: unknown[]) =>
    eventually(() => expect(rig.startsOf(node).map(({ value }) => value)).toEqual(values));
  const startAt = async (value: string) => {
    await rig.start();
    await pcs.connect(id);
    pcs.app(id, value);
  };

  it('starts once when the app becomes the chosen one, and again after another one', async () => {
    const node = changed({ startWhen: 'becomes', equals: 'Lightburn' });
    await startAt('Explorer');
    for (const value of ['Lightburn', 'Lightburn', 'Explorer', 'Lightburn']) pcs.app(id, value);
    await starts(node, ['Lightburn', 'Lightburn']);
    expect(rig.startsOf(node)[0]).toMatchObject({ previousValue: 'Explorer', observation: 'live' });
  });

  it('takes the first value after an interruption as the new baseline', async () => {
    const plain = changed({ startWhen: 'any' });
    const optedIn = changed({ startWhen: 'any', checkCurrent: true });
    await startAt('Explorer');
    pcs.disconnect(id);
    await pcs.connect(id);
    pcs.app(id, 'Lightburn');
    await starts(optedIn, ['Lightburn']);
    expect(rig.startsOf(optedIn)[0]).toMatchObject({ observation: 'current' });
    await quiet();
    expect(rig.startsOf(plain)).toEqual([]);
  });

  it('reads the value, and an older one only as the last known', async () => {
    trigger(ResourceFlowNodeType.PROCESSING_DEVICE_READ_STATE, {});
    await startAt('Lightburn');
    await expect(rig.reads.read(app)).resolves.toMatchObject({ available: true, value: 'Lightburn' });
    pcs.disconnect(id);
    await expect(rig.reads.read(app)).resolves.toMatchObject({
      available: false,
      value: null,
      reason: 'device_unreachable',
      lastKnown: { value: 'Lightburn' },
    });
  });

  it('lets a wait match what becomes true, never a value from before an interruption', async () => {
    changed({ startWhen: 'any' });
    await startAt('Lightburn');
    const wait = { ...app, condition: 'equals', equals: 'Lightburn', timeout: 20 };
    await expect(rig.waits.wait(wait)).resolves.toMatchObject({ outcome: 'matched', value: 'Lightburn' });
    pcs.disconnect(id);
    let over = false;
    const waiting = rig.waits.wait(wait).then((result) => {
      over = true;
      return result;
    });
    await pcs.connect(id);
    pcs.app(id, 'Explorer');
    await quiet();
    expect(over).toBe(false);
    pcs.app(id, 'Lightburn');
    await expect(waiting).resolves.toMatchObject({ outcome: 'matched' });
  });

  it('fails a wait and a read once the PC was removed', async () => {
    await startAt('Explorer');
    const failure = expect(rig.waits.wait({ ...app, equals: 'Lightburn', timeout: 20 })).rejects.toThrow(
      'no longer exists',
    );
    await quiet();
    await pcs.remove(id);
    await failure;
    await expect(rig.reads.read(app)).rejects.toThrow('no longer exists');
  });

  it('starts on an event that passes the filters, and on a lost connection', async () => {
    const usb = trigger(ResourceFlowNodeType.INPUT_DEVICE_EVENT, {
      event: 'usb_device_connected',
      filter_vendorId: 1133,
    });
    const lost = trigger(ResourceFlowNodeType.INPUT_DEVICE_HEALTH_CHANGED, {
      startWhen: 'becomes',
      states: ['unreachable'],
    });
    await startAt('Explorer');
    pcs.gateway.handleUsbConnectedEvent(id, { vendorId: 1, productId: 2 });
    pcs.gateway.handleUsbConnectedEvent(id, { vendorId: 1133, productId: 2 });
    pcs.disconnect(id);
    await eventually(() => expect(rig.startsOf(lost)).toHaveLength(1));
    expect(rig.startsOf(usb)).toMatchObject([{ data: { vendorId: 1133, productId: 2 } }]);
  });

  it('fails the control node of a PC that is not connected, and keeps whether it was delivered', async () => {
    const config = { ...app, parts: ['main'], action: 'lock' };
    const run = { nodeId: 'node', runId: 'run', compile: (text: string) => text };
    await expect(rig.controls.control(config, run)).rejects.toMatchObject({
      payload: { device: { outcome: 'unreachable', reason: 'device_unreachable', data: { delivered: false } } },
    });
    await pcs.connect(id);
    await expect(rig.controls.control(config, run)).resolves.toMatchObject({
      outcome: 'sent',
      data: { delivered: true },
    });
  });
});
