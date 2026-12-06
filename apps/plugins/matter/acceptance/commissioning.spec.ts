// Commissioning through the plugin's HTTP API, end to end: the real sidecar and matter.js controller, the plugin in a
// Nest host, and a virtual matter.js light. Needs mDNS over loopback. Covers each input form with the live list and
// detail, the naming step and renaming (written to the device), the failure paths (invalid code, wrong passcode, not
// found), duplicates and the one-at-a-time rule.
import {
  openSharingWindow,
  setupCodesFor,
  type VirtualDevice,
} from '../../../matter-sidecar/src/testing/virtual-device';
import {
  ADMIN_ONLY,
  auditActions,
  Cleanup,
  commission,
  commissioned,
  COMMISSIONER,
  everythingStored,
  expectNoSecrets,
  history,
  loopbackMdns,
  nodeDetail,
  nodeList,
  OPERATOR,
  reachable,
  settle,
  startSession,
  TEST_PAA,
  type Stack,
} from './commissioning.test-utils';

const deviceLabel = (device: VirtualDevice): string =>
  (device.node.state as unknown as { basicInformation: { nodeLabel: string } }).basicInformation.nodeLabel;
const putLabel = (stack: Stack, nodeId: string, body: object, headers = OPERATOR) =>
  stack.api().put(`/api/matter/nodes/${nodeId}/label`).set(headers).send(body);

describe('commissioning through the plugin API', () => {
  const mdns = loopbackMdns();
  const cleanup = new Cleanup();
  beforeAll(() => mdns.start());
  afterAll(() => mdns.stop());
  afterEach(() => cleanup.all());

  describe.each([
    ['the QR payload', (codes: VirtualDevice['codes']) => codes.qr],
    ['the 11-digit manual code', (codes: VirtualDevice['codes']) => codes.manual11],
    ['the 21-digit manual code', (codes: VirtualDevice['codes']) => codes.manual21],
  ])('with %s', (_name, pick) => {
    it('adds the device, read live with its identity, health and parts, audited, without any secret stored', async () => {
      const light = await cleanup.device();
      const stack = await cleanup.stack({ tuning: TEST_PAA });

      const session = await commission(stack, pick(light.codes));

      expect(session).toMatchObject({
        state: 'succeeded',
        step: 'completed',
        failure: null,
        attestation: { status: 'verified' },
        overrideAvailable: false,
        nodeLabel: 'Virtual light',
        labelWritable: true,
        finished: false,
      });
      expect(session.nodeId).toMatch(/^[0-9]+$/);
      expect(session.endpoints.length).toBeGreaterThan(0);
      expect(light.fabricIds()).toContain(stack.fabricId);

      const detail = await reachable(stack, session.nodeId);
      expect(detail).toMatchObject({
        nodeId: session.nodeId,
        fabricId: stack.fabricId,
        nodeLabel: 'Virtual light',
        attestationOverridden: false,
        identity: { vendorName: 'Attraccess tests', uniqueId: 'virtual-1', attestation: { status: 'verified' } },
        health: { state: 'reachable' },
      });
      expect(detail.endpoints.length).toBeGreaterThan(0);
      expect(detail.administrators).toEqual([expect.objectContaining({ isOwn: true })]);
      expect(await nodeList(stack)).toEqual([
        expect.objectContaining({ nodeId: session.nodeId, endpointCount: detail.endpoints.length }),
      ]);
      expect(
        (await stack.api().get(`/api/matter/nodes/${session.nodeId}/health`).set(OPERATOR).expect(200)).body.state,
      ).toBe('reachable');
      expect(auditActions(stack)).toEqual(
        expect.arrayContaining(['matter.commissioning_started', 'matter.node_commissioned']),
      );
      const entry = stack.host.auditLog.entries.find((event) => event.action === 'matter.node_commissioned');
      expect(entry?.details).toMatchObject({
        nodeId: session.nodeId,
        fabricId: stack.fabricId,
        uniqueId: 'virtual-1',
        vendorName: 'Attraccess tests',
        attestation: 'verified',
      });
      expect(stack.host.auditLog.rejected).toEqual([]);
      expectNoSecrets(await everythingStored(stack), light);
    }, 180_000);
  });

  it('writes the names of the naming step and of a rename to the device itself, audited', async () => {
    const light = await cleanup.device();
    const stack = await cleanup.stack({ tuning: TEST_PAA });
    const session = await commissioned(stack, light.codes.qr);
    await reachable(stack, session.nodeId);

    // The returning user finds the session again, then names the device. A commission-only user may do that.
    const current = (await stack.api().get('/api/matter/commissioning/sessions/current').set(COMMISSIONER)).body;
    expect(current).toMatchObject({ id: session.id, state: 'succeeded' });
    const finish = () => stack.api().post(`/api/matter/commissioning/sessions/${session.id}/finish`).set(COMMISSIONER);
    const finished = await finish().send({ label: 'Workshop light' }).expect(200);
    expect(finished.body).toMatchObject({ finished: true, nodeLabel: 'Workshop light' });
    expect(deviceLabel(light)).toBe('Workshop light');
    await finish().send({}).expect(409);
    // A null body is an empty response.
    expect((await stack.api().get('/api/matter/commissioning/sessions/current').set(COMMISSIONER)).text).toBe('');
    expect(auditActions(stack)).toEqual(
      expect.arrayContaining(['matter.node_label_changed', 'matter.commissioning_finished']),
    );
    expect((await nodeDetail(stack, session.nodeId)).nodeLabel).toBe('Workshop light');

    await putLabel(stack, session.nodeId, { label: 'Bench lamp' }, COMMISSIONER).expect(403);
    await putLabel(stack, session.nodeId, { label: 'x'.repeat(33) }).expect(400);
    const renamed = await putLabel(stack, session.nodeId, { label: 'Bench lamp' }).expect(200);
    expect(renamed.body).toEqual({ nodeId: session.nodeId, endpointId: 0, label: 'Bench lamp' });
    expect(deviceLabel(light)).toBe('Bench lamp');
    expect((await nodeList(stack))[0].nodeLabel).toBe('Bench lamp');
    // A part of this device has no name of its own to write.
    const part = await putLabel(stack, session.nodeId, { endpointId: 1, label: 'Nope' }).expect(409);
    expect(part.body.code).toBe('label_not_writable');
    await putLabel(stack, '1', { label: 'Nobody' }).expect(404);

    const entries = (await history(stack, session.nodeId)).items.filter(
      (item: { action: string }) => item.action === 'matter.node_label_changed',
    );
    expect(entries[0].details).toMatchObject({ nodeLabel: 'Bench lamp', previousNodeLabel: 'Workshop light' });
    expect(stack.host.auditLog.rejected).toEqual([]);
  }, 240_000);

  it('refuses a malformed code in the request body without echoing it, and starts nothing', async () => {
    const stack = await cleanup.stack({ tuning: TEST_PAA });
    const refused = await startSession(stack, '12345');
    expect(refused.status).toBe(400);
    expect(JSON.stringify(refused.body)).not.toContain('12345');
    // A well-formed code with a wrong check digit fails inside the session, before any device contact.
    const session = await commission(stack, '12345678901');
    expect(session).toMatchObject({ state: 'failed', failure: { code: 'invalid_code' } });
    expect(await nodeList(stack)).toHaveLength(0);
    expect(auditActions(stack)).toContain('matter.commissioning_failed');
  }, 120_000);

  it('reports a wrong passcode and an absent device explicitly, audits them and adds nothing', async () => {
    const light = await cleanup.device();
    const stack = await cleanup.stack({
      tuning: { commissioning: { ...TEST_PAA.commissioning, discoveryTimeoutMs: 4_000 } },
    });
    const wrong = setupCodesFor({
      passcode: light.passcode === 20202021 ? 20202022 : 20202021,
      discriminator: light.discriminator,
    });
    const refused = await commission(stack, wrong.manual11);
    expect(refused).toMatchObject({ state: 'failed', failure: { code: 'pase_failed' } });
    expect(light.fabricIds()).toEqual([]);

    const absent = await commission(stack, setupCodesFor({ passcode: 34970112, discriminator: 3001 }).qr);
    expect(absent).toMatchObject({ state: 'failed', failure: { code: 'device_not_found' } });
    expect(await nodeList(stack)).toHaveLength(0);
    expect(auditActions(stack).filter((action) => action === 'matter.commissioning_failed')).toHaveLength(2);

    // The right code still works afterwards.
    expect((await commission(stack, light.codes.manual11)).state).toBe('succeeded');
    expect(stack.host.auditLog.rejected).toEqual([]);
  }, 240_000);

  it('answers 409 busy to a second start, cancels the first one and frees the gate', async () => {
    const light = await cleanup.device();
    const stack = await cleanup.stack({
      tuning: { commissioning: { ...TEST_PAA.commissioning, discoveryTimeoutMs: 60_000 } },
    });
    const absent = setupCodesFor({ passcode: 34970112, discriminator: 3002 });
    const first = await startSession(stack, absent.qr);
    expect(first.status).toBe(201);
    expect(first.body).toMatchObject({ state: expect.stringMatching(/pending|running/) });

    const second = await startSession(stack, absent.manual11);
    expect(second.status).toBe(409);
    expect(second.body.code).toBe('busy');
    // No other fabric operation meanwhile either.
    const fabric = await stack.api().post('/api/matter/fabric/create').set(ADMIN_ONLY).send({});
    expect(fabric.body.code).toBe('busy');

    await stack.api().delete(`/api/matter/commissioning/sessions/${first.body.id}`).set(COMMISSIONER).expect(200);
    const ended = await settle(stack, first.body.id);
    expect(ended).toMatchObject({ state: 'failed', failure: { code: 'cancelled' } });
    expect(auditActions(stack)).toContain('matter.commissioning_cancelled');
    expect((await commission(stack, light.codes.qr)).state).toBe('succeeded');
  }, 180_000);

  it('answers already_commissioned with the existing node and adds no second one', async () => {
    const light = await cleanup.device();
    const stack = await cleanup.stack({ tuning: TEST_PAA });
    const first = await commissioned(stack, light.codes.qr);
    await reachable(stack, first.nodeId);

    // Re-open the window on the sidecar's own controller, as the device would offer after a factory-reset-less re-pair.
    const controller = stack.rig.platform().fabric?.controller;
    if (!controller) throw new Error('no controller');
    const reopened = await openSharingWindow(controller, first.nodeId);

    const again = await commission(stack, reopened.manual);
    expect(again).toMatchObject({
      state: 'failed',
      failure: { code: 'already_commissioned', existingNodeId: first.nodeId },
    });
    expect(await nodeList(stack)).toHaveLength(1);
    expect(light.fabricIds()).toHaveLength(1);
    expect(stack.host.auditLog.rejected).toEqual([]);
    expectNoSecrets(await everythingStored(stack), light, [reopened.manual, reopened.qr]);
  }, 240_000);
});
