// Strict attestation under the production policy (the virtual device carries matter.js test certificates) and the
// development override with its three gates. Needs mDNS over loopback.
import {
  auditActions,
  Cleanup,
  commission,
  COMMISSIONER,
  everythingStored,
  expectNoSecrets,
  loopbackMdns,
  nodeDetail,
  nodeList,
  OPERATOR,
  startSession,
} from './commissioning.test-utils';

describe('attestation', () => {
  const mdns = loopbackMdns();
  const cleanup = new Cleanup();
  beforeAll(() => mdns.start());
  afterAll(() => mdns.stop());
  afterEach(() => cleanup.all());

  it('rejects the virtual device under the production policy, naming finding types only, and refuses the override', async () => {
    const light = await cleanup.device();
    const stack = await cleanup.stack();

    const session = await commission(stack, light.codes.qr);

    expect(session).toMatchObject({
      state: 'failed',
      failure: { code: 'attestation_failed', attestationFindings: expect.arrayContaining(['PaaNotTrusted']) },
      attestation: { status: 'failed' },
      overrideAvailable: false,
    });
    expect(light.fabricIds()).toEqual([]);
    expect(await nodeList(stack)).toHaveLength(0);
    expect(auditActions(stack)).toContain('matter.commissioning_failed');
    expect(JSON.stringify(stack.host.auditLog.entries)).toContain('PaaNotTrusted');

    // The sidecar flag is off: even a permitted, confirmed request is refused, and no session starts.
    const refused = await startSession(stack, light.codes.qr, OPERATOR, { attestationOverride: { confirmed: true } });
    expect(refused.status).toBe(403);
    expect(refused.body.code).toBe('attestation_override_disabled');
    expect(light.fabricIds()).toEqual([]);
    expectNoSecrets(await everythingStored(stack), light);
  }, 180_000);

  it('allows the override only with the sidecar flag, the manage permission and the confirmation, and records it as unverified', async () => {
    const light = await cleanup.device();
    const stack = await cleanup.stack({ config: { allowAttestationOverride: true } });
    expect(stack.rig.logs.join('\n')).toContain('the attestation override is enabled');

    const failed = await commission(stack, light.codes.qr, OPERATOR);
    expect(failed).toMatchObject({ state: 'failed', overrideAvailable: true, failure: { code: 'attestation_failed' } });

    // Without the manage permission, or without the explicit confirmation, nothing starts.
    const forbidden = await startSession(stack, light.codes.qr, COMMISSIONER, {
      attestationOverride: { confirmed: true },
    });
    expect(forbidden.status).toBe(403);
    expect(forbidden.body.code).toBe('attestation_override_forbidden');
    const unconfirmed = await startSession(stack, light.codes.qr, OPERATOR, {
      attestationOverride: { confirmed: false },
    });
    expect(unconfirmed.status).toBe(400);
    expect(light.fabricIds()).toEqual([]);

    const session = await commission(stack, light.codes.qr, OPERATOR, { attestationOverride: { confirmed: true } });
    expect(session).toMatchObject({
      state: 'succeeded',
      attestation: { status: 'overridden', findings: expect.arrayContaining(['PaaNotTrusted']) },
    });
    const overridden = {
      attestationOverridden: true,
      identity: { attestation: { status: 'unverified' } },
    };
    expect(await nodeDetail(stack, session.nodeId)).toMatchObject(overridden);
    expect(auditActions(stack)).toContain('matter.commissioning_attestation_overridden');
    expect(stack.host.auditLog.rejected).toEqual([]);

    // The outcome is the one fact the device cannot tell later: it survives a restart of the sidecar.
    await stack.stopSidecar();
    await stack.startSidecar();
    expect(await nodeDetail(stack, session.nodeId)).toMatchObject(overridden);
    expectNoSecrets(await everythingStored(stack), light);
  }, 240_000);
});
