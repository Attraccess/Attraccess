// A door lock's state on the device API (ATT-1548): jammed, asleep and offline are each their own condition, a
// jammed lock is an alarm, and a change Attraccess did not ask for reads "external".
import {
  createMatterHarness,
  endpoint,
  FABRIC_ID,
  health,
  node,
  type MatterHarness,
} from '../testing/matter-harness.test-utils';

const DOOR_LOCK = 0x0101;
const LOCK_STATE = 0x0000;
const DOOR_STATE = 0x0003;

const lock = () =>
  endpoint(1, [DOOR_LOCK], {
    deviceTypes: [{ deviceTypeId: 0x000a, revision: 1 }],
    clusters: [
      {
        clusterId: DOOR_LOCK,
        role: 'server',
        revision: 7,
        featureMap: 1 << 5,
        attributeIds: [LOCK_STATE, DOOR_STATE],
        acceptedCommandIds: [0x00, 0x01],
      },
    ],
  });

describe('Matter door lock state', () => {
  let h: MatterHarness;
  beforeEach(() => {
    h = createMatterHarness();
    h.fake.nodes = [node('5', { endpoints: [endpoint(0, [0x0028]), lock()] })];
    h.fake.attributes.set('5', [
      { endpointId: 1, clusterId: DOOR_LOCK, attributeId: LOCK_STATE, value: 1 },
      { endpointId: 1, clusterId: DOOR_LOCK, attributeId: DOOR_STATE, value: 1 },
    ]);
  });
  afterEach(() => h.close());

  const values = async () => {
    const view = await h.state.read('5', 1);
    const doorLock = view.capabilities.find((capability) => capability.key === 'doorLock');
    return Object.fromEntries(
      (doorLock?.values ?? []).map((value) => [
        value.key,
        { value: value.value, alarm: value.alarm, attention: value.attention },
      ]),
    );
  };

  it('reads a reachable, closed and locked lock as ok', async () => {
    expect(await values()).toMatchObject({
      lockState: { value: 'locked', alarm: false },
      condition: { value: 'ok', alarm: false, attention: false },
      doorState: { value: 'closed' },
    });
  });

  it('calls a jammed door an alarm', async () => {
    h.fake.attributes.set('5', [
      { endpointId: 1, clusterId: DOOR_LOCK, attributeId: LOCK_STATE, value: 0 },
      { endpointId: 1, clusterId: DOOR_LOCK, attributeId: DOOR_STATE, value: 2 },
    ]);
    expect(await values()).toMatchObject({
      condition: { value: 'jammed', alarm: true },
      doorState: { value: 'jammed', alarm: true },
      lockState: { value: 'notFullyLocked', attention: true },
    });
  });

  it('calls a lock jammed when the sidecar reports its jam as the node fault, not offline', async () => {
    h.fake.health.set('5', health('5', { state: 'faulted' }));
    expect((await values()).condition).toEqual({ value: 'jammed', alarm: true, attention: false });
    const view = await h.state.read('5', 1);
    const commands = view.capabilities.find((capability) => capability.key === 'doorLock')?.commands ?? [];
    // Its commands say why they are unavailable: a fault, not an unreachable device.
    expect(Object.fromEntries(commands.map((command) => [command.id, command.reason]))).toMatchObject({
      lock: 'faulted',
      unlock: 'faulted',
    });
  });

  it.each([
    ['sleeping', 'asleep'],
    ['unreachable', 'offline'],
    ['stale', 'offline'],
  ] as const)('calls a %s lock %s, whatever it last reported', async (state, condition) => {
    h.fake.health.set('5', health('5', { state }));
    expect((await values()).condition).toEqual({ value: condition, alarm: false, attention: true });
  });

  it('marks a change Attraccess did not ask for as external', async () => {
    h.fake.attributes.set('5', [
      { endpointId: 1, clusterId: DOOR_LOCK, attributeId: LOCK_STATE, value: 2 },
      { endpointId: 1, clusterId: DOOR_LOCK, attributeId: DOOR_STATE, value: 1 },
    ]);
    // A report of the state it had, then the change: only a change is someone's doing.
    for (const value of [1, 2]) {
      h.fake.emit('device.state', {
        fabricId: FABRIC_ID,
        nodeId: '5',
        endpointId: 1,
        clusterId: DOOR_LOCK,
        attributeId: LOCK_STATE,
        value,
        observedAt: new Date().toISOString(),
        source: 'subscription_report',
      });
      await h.ingestion.idle();
    }
    expect(await values()).toMatchObject({
      lockState: { value: 'unlocked' },
      lastChange: { value: 'external', attention: true },
    });
  });
});
