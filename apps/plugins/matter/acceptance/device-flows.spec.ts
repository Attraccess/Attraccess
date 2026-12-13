// A Matter plug in flows, end to end (ATT-1010): the real sidecar and matter.js controller with a virtual metering plug,
// the plugin in a Nest host, and the host's own device nodes. The plug's lifetime counter is read from the device, and
// its power starts and holds up flows.
import { ResourceFlowNodeType } from '@attraccess/application-models';
import { Logger } from '@nestjs/common';
import { DeviceFlowRig, eventually } from '../../../api/src/devices/testing/device-flow-rig.test-fixture';
import { freeUdpPort } from '../../../matter-sidecar/src/testing/ports';
import { startVirtualPowerMeter, type VirtualPowerMeter } from '../../../matter-sidecar/src/testing/virtual-devices';
import { Cleanup, commissioned, loopbackMdns, reachable, TEST_PAA, type Stack } from './commissioning.test-utils';

const T = ResourceFlowNodeType;
const POWER = 'electricalPower.activePower';
const ENERGY = 'electricalEnergy.importedCumulative';

describe('a Matter plug in flows', () => {
  const mdns = loopbackMdns();
  const cleanup = new Cleanup();
  const rig = new DeviceFlowRig();
  let stack: Stack;
  let plug: VirtualPowerMeter;
  let part: { provider: string; deviceId: string; part: string };

  const values = (nodeId: string) => rig.startsOf(nodeId).map(({ value }) => value);
  const measure = async (milliwatts: number) => {
    await plug.measure(milliwatts, 1_002_845_678);
    await eventually(() => {
      const reading = rig.watch.model('matter', part.deviceId)?.reading('1', POWER);
      expect(reading).toMatchObject({ available: true, value: milliwatts / 1000 });
    }, 30_000);
  };

  beforeAll(async () => {
    for (const level of ['debug', 'log', 'warn'] as const)
      jest.spyOn(Logger.prototype, level).mockImplementation(() => undefined);
    mdns.start();
    plug = await startVirtualPowerMeter(cleanup.tmp(), await freeUdpPort());
    cleanup.add(() => plug.stop());
    await plug.measure(5_000, 1_000_500_000);
    stack = await cleanup.stack({ tuning: TEST_PAA });
    const { nodeId } = await commissioned(stack, plug.codes.manual11);
    await reachable(stack, nodeId);
    if (!stack.host.provider) throw new Error('the plugin registered no devices');
    rig.offer('matter', stack.host.provider);
    part = { provider: 'matter', deviceId: nodeId, part: '1' };
  }, 240_000);
  afterAll(async () => {
    await rig.stop();
    await cleanup.all();
    mdns.stop();
    jest.restoreAllMocks();
  }, 60_000);

  it('reads the lifetime counter from the plug, before any report of it could have arrived', async () => {
    const energy = { ...part, state: ENERGY, readFrom: 'device' };
    expect(await rig.reads.read(energy)).toMatchObject({ available: true, value: 1000.5, unit: 'kWh' });
    await plug.measure(5_000, 1_002_845_678);
    const readings = await Promise.all([rig.reads.read(energy), rig.reads.read(energy)]);
    expect(readings.map(({ value }) => value)).toEqual([1002.845678, 1002.845678]);
  }, 120_000);

  it('starts a flow once per crossing, also while a wait holds one up', async () => {
    const power = { ...part, state: POWER };
    const running = rig.addNode(T.INPUT_DEVICE_STATE_CHANGED, {
      ...power,
      startWhen: 'above',
      limit: 100,
      hysteresis: 10,
    });
    await rig.start();
    await measure(5_000);
    await measure(1_500_000);
    await eventually(() => expect(values(running)).toEqual([1500]));
    const idle = rig.waits.wait({ ...power, condition: 'below', limit: 20, timeout: 120 });
    // Not back past the hysteresis: the same crossing.
    await measure(95_000);
    await measure(1_400_000);
    await measure(10_000);
    await expect(idle).resolves.toMatchObject({ outcome: 'matched', value: 10 });
    await measure(1_600_000);
    await eventually(() => expect(values(running)).toEqual([1500, 1600]));
    expect(rig.startsOf(running)[0]).toMatchObject({ unit: 'W', observation: 'live', available: true });
  }, 180_000);

  it('says so when the plug is gone, with no reading instead of an old one', async () => {
    await plug.stop();
    await eventually(() => expect(rig.watch.model('matter', part.deviceId)?.health.state).toBe('unreachable'), 180_000);
    expect(await rig.reads.read({ ...part, state: ENERGY, readFrom: 'device' })).toMatchObject({
      available: false,
      value: null,
      lastKnown: { value: 1002.845678 },
    });
  }, 240_000);
});
