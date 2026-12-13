// Two API instances on one database see the same device change: only the one with the provider's lock starts the flow.
// Every instance has services and connections of its own; only the database is shared.
import { ResourceFlowNodeType } from '@attraccess/application-models';
import { Client } from 'pg';
import { DeviceFlowRig, eventually, quiet } from '../../../devices/testing/device-flow-rig.test-fixture';
import { FakeDeviceProvider } from '../../../devices/testing/fake-device-provider.test-fixture';
import { createTestDatabaseLocation, type TestDatabaseLocation } from '../../../test-utils/test-database';
import { PostgresDeviceEvaluationLock } from './postgres-device-evaluation-lock';

const PROVIDER = 'tested';
const NODE = 'power-above';

describe('the evaluation lock of two API instances (PostgreSQL)', () => {
  let database: TestDatabaseLocation;
  let instances: { rig: DeviceFlowRig; provider: FakeDeviceProvider }[];
  const configured = process.env.DATABASE_URL;

  const instance = async (power: number) => {
    const rig = new DeviceFlowRig(new PostgresDeviceEvaluationLock());
    const provider = new FakeDeviceProvider();
    provider.set('power', power);
    rig.offer(PROVIDER, provider);
    rig.addNode(
      ResourceFlowNodeType.INPUT_DEVICE_STATE_CHANGED,
      { provider: PROVIDER, deviceId: 'plug', part: 'main', state: 'power', startWhen: 'above', limit: 100 },
      NODE,
    );
    instances.push({ rig, provider });
    await rig.start();
    return rig;
  };
  /** The device changes; every instance hears it. */
  const report = async (power: number) => {
    for (const { provider } of instances) provider.set('power', power);
    await quiet();
  };
  const starts = () => instances.map(({ rig }) => rig.startsOf(NODE).map(({ value }) => value));
  const holds = (rig: DeviceFlowRig) => eventually(() => expect(rig.evaluator.holds(PROVIDER)).toBe(true));

  beforeEach(async () => {
    database = await createTestDatabaseLocation();
    process.env.DATABASE_URL = database.location;
    instances = [];
  });

  afterEach(async () => {
    for (const { rig } of instances) await rig.stop();
    if (configured === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = configured;
    await database.remove();
  });

  it('starts a flow once for one change, however many instances see it', async () => {
    const first = await instance(50);
    await holds(first);
    const second = await instance(50);
    await second.save();
    expect(second.evaluator.holds(PROVIDER)).toBe(false);
    await report(120);
    await report(50);
    await report(130);
    expect(starts()).toEqual([[120, 130], []]);
  });

  it('lets another instance take over from a baseline when the first one stops', async () => {
    const first = await instance(50);
    await holds(first);
    const second = await instance(50);
    await first.stop();
    // Crossed while nobody judged: the new holder finds the value and starts nothing.
    instances[1].provider.set('power', 150);
    await second.save();
    await holds(second);
    await quiet();
    expect(starts()).toEqual([[], []]);
    instances[1].provider.set('power', 50);
    instances[1].provider.set('power', 160);
    await eventually(() => expect(starts()).toEqual([[], [160]]));
  });

  it('stops starting flows when the connection with the lock is cut, and another instance goes on', async () => {
    const first = await instance(50);
    await holds(first);
    const second = await instance(50);
    const admin = new Client({ connectionString: database.location });
    await admin.connect();
    await admin.query(
      `SELECT pg_terminate_backend(pid) FROM pg_stat_activity
       WHERE application_name = 'attraccess-leader-lock' AND datname = current_database()`,
    );
    await admin.end();
    await eventually(() => expect(first.evaluator.holds(PROVIDER)).toBe(false));
    await second.save();
    await holds(second);
    await report(140);
    expect(starts()).toEqual([[], [140]]);
  });
});
