// Interrupted commissioning: the sidecar stops, or the plugin restarts, while a session runs. The session fails
// explicitly and is audited; nothing pretends to resume and nothing stays locked; a new session with the same code
// succeeds. The device starts only after the first attempt so that the attempt is certain to be mid-flight.
import { freeUdpPort } from '../../../matter-sidecar/src/testing/ports';
import {
  randomCommissioningCredentials,
  setupCodesFor,
  startVirtualDevice,
} from '../../../matter-sidecar/src/testing/virtual-device';
import {
  attached,
  auditActions,
  Cleanup,
  commission,
  COMMISSIONER,
  everythingStored,
  expectNoSecrets,
  loopbackMdns,
  nodeList,
  sessionOf,
  settle,
  startSession,
  TEST_PAA,
  until,
} from './commissioning.test-utils';

const SLOW_DISCOVERY = { commissioning: { ...TEST_PAA.commissioning, discoveryTimeoutMs: 120_000 } };

describe('interrupted commissioning', () => {
  const mdns = loopbackMdns();
  const cleanup = new Cleanup();
  beforeAll(() => mdns.start());
  afterAll(() => mdns.stop());
  afterEach(() => cleanup.all());

  async function laterDevice() {
    const credentials = randomCommissioningCredentials();
    const codes = setupCodesFor(credentials);
    const start = async () => {
      const device = await startVirtualDevice(cleanup.tmp(), await freeUdpPort(), credentials);
      cleanup.add(() => device.stop());
      return device;
    };
    return { codes, start };
  }

  it('ends as interrupted when the sidecar stops mid-session, audits it, and a new session with the same code succeeds', async () => {
    const later = await laterDevice();
    const stack = await cleanup.stack({ tuning: SLOW_DISCOVERY });
    const started = await startSession(stack, later.codes.qr);
    expect(started.status).toBe(201);
    await until(async () => (await sessionOf(stack, started.body.id)).step, 15_000, 'the first step');

    await stack.stopSidecar();
    const interrupted = await settle(stack, started.body.id);
    expect(interrupted).toMatchObject({ state: 'interrupted', failure: { code: 'interrupted' }, nodeId: null });
    await until(() => auditActions(stack).includes('matter.commissioning_interrupted'), 10_000, 'the audit entry');

    // Nothing resumes: the new sidecar knows no session, and the old one stays interrupted.
    await stack.startSidecar({ tuning: SLOW_DISCOVERY });
    const device = await later.start();
    expect((await sessionOf(stack, started.body.id)).state).toBe('interrupted');
    expect(await nodeList(stack)).toHaveLength(0);

    const again = await commission(stack, later.codes.qr);
    expect(again).toMatchObject({ state: 'succeeded', failure: null });
    expect(device.fabricIds()).toContain(stack.fabricId);
    expect(await nodeList(stack)).toHaveLength(1);
    expect(stack.host.auditLog.rejected).toEqual([]);
    expectNoSecrets(await everythingStored(stack), device);
  }, 240_000);

  it('fails the session explicitly when the plugin restarts mid-session, with no lock left', async () => {
    const later = await laterDevice();
    const stack = await cleanup.stack({ tuning: SLOW_DISCOVERY });
    const started = await startSession(stack, later.codes.manual11);
    expect(started.status).toBe(201);
    await until(async () => (await sessionOf(stack, started.body.id)).step, 15_000, 'the first step');

    await stack.restartPlugin();

    // The stopping plugin recorded the end of the session.
    const interrupted = stack.host.auditLog.entries.filter(
      (entry) => entry.action === 'matter.commissioning_interrupted',
    );
    expect(interrupted.map((entry) => entry.details)).toEqual([
      expect.objectContaining({ sessionRef: started.body.id, reason: 'plugin_restart' }),
    ]);
    // The new plugin has no memory of the session: it is not offered, and it cannot be read.
    expect((await stack.api().get('/api/matter/commissioning/sessions/current').set(COMMISSIONER)).text).toBe('');
    await stack.api().get(`/api/matter/commissioning/sessions/${started.body.id}`).set(COMMISSIONER).expect(404);

    await attached(stack.host);
    const device = await later.start();
    const again = await commission(stack, later.codes.manual11);
    expect(again).toMatchObject({ state: 'succeeded', failure: null });
    expect(device.fabricIds()).toContain(stack.fabricId);
    expect(await nodeList(stack)).toHaveLength(1);
    expect(stack.host.auditLog.rejected).toEqual([]);
    expectNoSecrets(await everythingStored(stack), device);
  }, 240_000);
});
