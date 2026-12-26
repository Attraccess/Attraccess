import { BridgesService } from '../bridge/bridges.service';
import { EXPOSES, fakeDevice } from '../testing/devices.fixture';
import { pause, TEST_TIMINGS, until, Zigbee2MqttRig } from '../testing/rig.test-utils';
import { FirmwareUpdates } from './firmware';

const PLUG = '0x00158d0001111111';
const UPDATE = 'device/ota_update/update';

describe('firmware', () => {
  let rig: Zigbee2MqttRig;
  let firmware: FirmwareUpdates;
  beforeEach(async () => {
    rig = new Zigbee2MqttRig();
    rig.z2m.devices = [fakeDevice(PLUG, 'Saw plug', EXPOSES.plug, { ota: true })];
    // Answers when the update ends, not at once.
    rig.z2m.unanswered.add(UPDATE);
    await rig.start();
    firmware = new FirmwareUpdates(rig.bridges);
  });
  afterEach(() => {
    firmware.close();
    return rig.stop();
  });

  const published = () => rig.broker.published.filter(({ topic }) => topic.includes('ota_update'));
  const asked = () =>
    published()
      .filter(({ topic }) => topic.endsWith('/update'))
      .map(({ payload }) => (JSON.parse(payload) as { transaction: string }).transaction);
  const progress = (state: string) => rig.z2m.report('Saw plug', { update: { state } });
  const ends = (error?: string) =>
    rig.z2m.send(`bridge/response/${UPDATE}`, {
      data: error ? {} : { id: PLUG },
      status: error ? 'error' : 'ok',
      ...(error ? { error } : {}),
      transaction: asked().at(-1),
    });

  it('checks, installs once and shows progress and the failure', async () => {
    await expect(firmware.check(PLUG)).resolves.toEqual({ available: false });
    await firmware.install(PLUG);
    rig.z2m.report('Saw plug', { update: { state: 'updating', progress: 35, remaining: 360 } });
    await pause();
    expect(firmware.state(PLUG)).toMatchObject({ state: 'updating', progress: 35, remainingSeconds: 360 });
    await expect(firmware.install(PLUG)).rejects.toThrow('running already');
    ends('device did not respond');
    await pause();
    expect(firmware.state(PLUG)).toMatchObject({ error: 'device did not respond', aborted: false, updated: false });
    expect(published().some(({ topic }) => topic.includes('downgrade'))).toBe(false);
    progress('idle');
    await pause();
    expect(firmware.state(PLUG).error).toBeNull();
  });

  it('keeps quiet about how an update ended while nothing is known about the firmware', async () => {
    await firmware.install(PLUG);
    ends('device did not respond');
    await pause();
    expect(firmware.state(PLUG)).toMatchObject({ state: null, error: null, aborted: false });
    progress('available');
    await pause();
    expect(firmware.state(PLUG).error).toBe('device did not respond');
  });

  it('says an update was installed only as long as no other one is offered', async () => {
    await firmware.install(PLUG);
    ends();
    progress('idle');
    await pause();
    expect(firmware.state(PLUG)).toMatchObject({ updated: true, online: true });
    progress('available');
    await pause();
    expect(firmware.state(PLUG).updated).toBe(false);
  });

  it.each(['before', 'after'])('tells one that was stopped from a failure, answered %s it', async (order) => {
    rig.z2m.unanswered.add(`${UPDATE}/abort`);
    await firmware.install(PLUG);
    await firmware.abort(PLUG);
    expect(published().at(-1)?.topic).toBe(`zigbee2mqtt/bridge/request/${UPDATE}/abort`);
    const answers = [
      () => rig.z2m.send(`bridge/response/${UPDATE}/abort`, { data: { id: PLUG }, status: 'ok' }),
      () => ends("OTA update of 'Saw plug' failed (aborted)"),
    ];
    for (const answer of order === 'before' ? answers : answers.reverse()) answer();
    progress('available');
    await pause();
    expect(firmware.state(PLUG)).toMatchObject({ aborted: true, error: expect.stringContaining('failed') });

    // The next one that fails was not stopped.
    await firmware.install(PLUG);
    ends('device did not respond');
    await pause();
    expect(firmware.state(PLUG)).toMatchObject({ aborted: false, error: 'device did not respond' });
  });

  it('is a failure when there was nothing to stop', async () => {
    rig.z2m.errors.set(`${UPDATE}/abort`, 'No OTA in progress');
    await firmware.install(PLUG);
    await firmware.abort(PLUG);
    await pause();
    ends('device did not respond');
    await pause();
    expect(firmware.state(PLUG).aborted).toBe(false);
  });

  it('forgets how the last update ended wherever the next one starts', async () => {
    const other = new BridgesService(rig.context, TEST_TIMINGS);
    await other.onModuleInit();
    await until(() => other.all()[0].online && other.all()[0].inventory !== null);
    const elsewhere = new FirmwareUpdates(other);
    await firmware.install(PLUG);
    ends('device did not respond');
    progress('available');
    await until(() => elsewhere.state(PLUG).error !== null);
    await firmware.install(PLUG);
    await until(() => elsewhere.state(PLUG).error === null);
    elsewhere.close();
    await other.onModuleDestroy();
  });

  it('is remembered only for devices Zigbee2MQTT lists', async () => {
    for (const id of ['0x00158d0009999999', 'constructor', '']) {
      const transaction = `attraccess-ota:${id}:1`;
      rig.z2m.send(`bridge/response/${UPDATE}`, { data: {}, status: 'error', error: 'x', transaction });
      rig.z2m.send(`bridge/request/${UPDATE}/abort`, { id });
    }
    await pause();
    expect((Reflect.get(firmware, 'results') as Map<string, unknown>).size).toBe(0);
    expect((Reflect.get(firmware, 'aborting') as Set<string>).size).toBe(0);
  });

  it('is offered only for a device that has it', async () => {
    rig.z2m.devices = [fakeDevice(PLUG, 'Saw plug', EXPOSES.plug)];
    rig.z2m.list();
    await pause();
    expect(firmware.state(PLUG).supported).toBe(false);
    await expect(firmware.install(PLUG)).rejects.toThrow('no firmware updates');
  });
});
