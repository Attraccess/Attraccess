// The paths where the sidecar refuses, restarts or goes away during commissioning, and the other failure mappings.
import { SidecarRequestError, SidecarTimeoutError, SidecarUnavailableError } from '../client/errors';
import { parseArgs } from '../commands/executable';
import { sidecarSession } from '../testing/commissioning-session.test-utils';
import {
  ADMIN,
  createMatterHarness,
  FakeMatter,
  node,
  waitFor,
  type MatterHarness,
} from '../testing/matter-harness.test-utils';
import { MATTER_AUDIT_DOMAIN } from '../connection/audit';
import { auditSubjectId, nodeKey } from '../devices/subject';
import { removalFailure, startFailure } from './errors';

const CODE = '34970112332';

describe('commissioning that does not go to plan', () => {
  let h: MatterHarness;
  let fake: FakeMatter;
  let session = sidecarSession();

  const interrupted = () => h.last('matter.commissioning_interrupted')?.details.reason;

  beforeEach(() => {
    fake = new FakeMatter();
    session = sidecarSession();
    fake.handlers['commissioning.start'] = () => session;
    fake.handlers['commissioning.get'] = () => session;
    fake.handlers['commissioning.cancel'] = () =>
      (session = { ...session, state: 'failed', failure: { code: 'cancelled' } });
    h = createMatterHarness({ fake });
  });
  afterEach(() => h.close());

  const start = () => h.commissioning.start({ setupCode: CODE }, ADMIN);
  const state = (id: string) => h.commissioning.get(id, ADMIN.userId).state;

  it('cancels on the sidecar when asked to', async () => {
    const { id } = await start();
    expect((await h.commissioning.cancel(id, ADMIN.userId)).state).not.toBe('pending');
    expect(fake.sent('commissioning.cancel')).toHaveLength(1);
    // Cancelling an ended session changes nothing.
    await h.commissioning.cancel(id, ADMIN.userId);
    expect(fake.sent('commissioning.cancel')).toHaveLength(1);
  });

  it.each([
    [new SidecarRequestError('gone', { code: 'not_found' }), 'sidecar_restart'],
    [new SidecarUnavailableError('gone'), 'connection_lost'],
  ])('ends the session as interrupted when the cancel fails with %s', async (error, reason) => {
    const { id } = await start();
    fake.handlers['commissioning.cancel'] = () => {
      throw error;
    };
    expect((await h.commissioning.cancel(id, ADMIN.userId)).state).toBe('interrupted');
    expect(interrupted()).toBe(reason);
  });

  it('interrupts when another sidecar run sends its first event', async () => {
    const { id } = await start();
    fake.emit('fabric.changed', {});
    expect(['pending', 'running']).toContain(state(id));
    Object.assign(fake, { streamInstanceId: '00000000-0000-4000-8000-00000000000f' });
    fake.emit('fabric.changed', {});
    await waitFor(() => state(id) === 'interrupted');
    expect(interrupted()).toBe('sidecar_restart');
  });

  it('records a session it does not know as interrupted by the restart, once', async () => {
    const progress = { sessionId: session.sessionId, state: 'succeeded' };
    fake.emit('commissioning.progress', progress);
    fake.emit('commissioning.progress', progress);
    await waitFor(() => h.actions().includes('matter.commissioning_interrupted'));
    expect(h.actions().filter((action) => action === 'matter.commissioning_interrupted')).toHaveLength(1);
    expect(interrupted()).toBe('plugin_restart');
  });

  it('cancels a session of an earlier run that holds the sidecar, and starts again', async () => {
    const orphan = '00000000-0000-4000-8000-0000000000aa';
    let busy = true;
    fake.handlers['commissioning.start'] = () => {
      if (!busy) return session;
      busy = false;
      throw new SidecarRequestError('busy', { code: 'busy', details: { sessionId: orphan } });
    };
    fake.handlers['commissioning.get'] = () => ({ ...session, state: 'failed', failure: { code: 'cancelled' } });
    await start();
    expect(fake.sent('commissioning.cancel')[0].params).toEqual({ sessionId: orphan });
    expect(fake.sent('commissioning.start')).toHaveLength(2);
    expect(interrupted()).toBe('plugin_restart');
  });

  it('passes a busy sidecar on when it names no session', async () => {
    fake.handlers['commissioning.start'] = () => {
      throw new SidecarRequestError('busy', { code: 'busy' });
    };
    await expect(start()).rejects.toBeDefined();
    expect(fake.sent('commissioning.start')).toHaveLength(1);
    expect(h.gate.busy).toBe(false);
  });

  it.each([
    ['validation_failed', 400, 'invalid_code'],
    ['attestation_override_disabled', 403, 'attestation_override_disabled'],
    ['insecure_transport', 403, 'insecure_transport'],
    ['fabric_absent', 409, 'fabric_absent'],
    ['storage_unavailable', 503, 'storage_unavailable'],
    ['unsupported_capability', 503, 'unsupported_capability'],
  ])('answers a start refused with %s as %i %s', (code, status, answered) => {
    const failure = startFailure(new SidecarRequestError('no', { code: code as never }));
    expect(failure.getStatus()).toBe(status);
    expect(failure.getResponse()).toMatchObject({ code: answered });
  });

  it('names the fabric of a commissioned device it could not read, so the device history finds the entry', async () => {
    fake.nodes = [node('11')];
    fake.handlers['inventory.get'] = () => {
      throw new SidecarUnavailableError('gone');
    };
    const { id } = await start();
    session = { ...session, state: 'succeeded', step: 'completed', nodeId: '11' };
    await waitFor(() => state(id) === 'succeeded');
    expect(h.last('matter.node_commissioned')).toMatchObject({
      subject: { type: 'matter.node', id: auditSubjectId(nodeKey('4242', '11')) },
      details: { fabricId: '4242', nodeId: '11', subjectLabel: 'node 11' },
    });
    const page = await h.history.page('4242', '11');
    expect(page.status === 'ok' && page.items.map((item) => item.action)).toEqual(['matter.node_commissioned']);
  });

  it('carries the snapshot of the node a session entry is about', async () => {
    fake.nodes = [node('11')];
    const { id } = await start();
    session = { ...session, state: 'succeeded', step: 'completed', nodeId: '11' };
    await waitFor(() => state(id) === 'succeeded');
    await h.commissioning.finish(id, ADMIN.userId, { label: 'Door' });
    expect(h.last('matter.commissioning_finished')?.details).toEqual({
      sessionRef: id,
      subjectLabel: 'Door (Acme Plug, node 11)',
      fabricId: '4242',
      nodeId: '11',
      uniqueId: 'U-11',
      nodeLabel: 'Door',
      vendorName: 'Acme',
      productName: 'Plug',
      serialNumber: 'SN-11',
      nameSet: true,
      endpointNames: 0,
    });
  });

  it('names the node already in the fabric on a failed session, and only a label on one about no node', async () => {
    fake.nodes = [node('9')];
    const first = await start();
    session = { ...session, state: 'failed', failure: { code: 'already_commissioned', existingNodeId: '9' } };
    await waitFor(() => state(first.id) === 'failed');
    expect(h.last('matter.commissioning_failed')?.details).toMatchObject({
      sessionRef: first.id,
      subjectLabel: 'Plug 9 (Acme Plug, node 9)',
      fabricId: '4242',
      nodeId: '9',
      existingNodeId: '9',
      serialNumber: 'SN-9',
      failure: 'already_commissioned',
    });
    expect(h.last('matter.commissioning_started')?.details).toEqual({
      sessionRef: first.id,
      subjectLabel: `Matter commissioning session ${first.id}`,
      attestationOverride: false,
    });
    expect(JSON.stringify(h.entries())).not.toContain(CODE);
  });

  it.each([
    [{ code: 'carrier_unavailable', carrierReason: 'reader_busy' }],
    [{ code: 'ble_disconnected', carrierReason: 'disconnected' }],
  ] as const)('records a Bluetooth failure with fields its audit policy declares: %o', async (failure) => {
    const first = await start();
    session = { ...session, state: 'failed', step: 'connecting_ble', failure };
    await waitFor(() => state(first.id) === 'failed');
    const details = h.last('matter.commissioning_failed')?.details ?? {};
    expect(details).toMatchObject({ failure: failure.code, carrierReason: failure.carrierReason });
    // The host drops an entry with an undeclared field or a value outside its policy (ATT-1008 QA).
    const policy = MATTER_AUDIT_DOMAIN.actions.find((entry) => entry.action === 'matter.commissioning_failed');
    for (const [key, value] of Object.entries(details)) {
      const field = policy?.details?.[key as keyof typeof policy.details] as { oneOf?: readonly string[] } | undefined;
      expect([key, field !== undefined]).toEqual([key, true]);
      if (field?.oneOf) expect(field.oneOf).toContain(value);
    }
  });

  it('answers a removal of a device no longer in the fabric with the translated not_found code', () => {
    const failure = removalFailure(new SidecarRequestError('gone', { code: 'not_found' }));
    expect(failure.getStatus()).toBe(409);
    expect(failure.getResponse()).toMatchObject({ code: 'not_found' });
  });

  it.each([
    [new SidecarRequestError('x', { code: 'unsupported_capability' }), 'sidecar_incompatible'],
    [new SidecarRequestError('x', { code: 'device_unreachable' }), 'device_unreachable'],
    [new SidecarTimeoutError('x'), 'timeout'],
    [new Error('x'), 'sidecar_unavailable'],
  ])('says why a read failed (%s)', async (error, reason) => {
    fake.nodes = [node('5')];
    fake.handlers['attributes.read'] = () => {
      throw error;
    };
    await expect(h.endpointReads.read('5', 1)).rejects.toMatchObject({ reason });
  });
});

describe('command arguments', () => {
  const declared: Parameters<typeof parseArgs>[0] = {
    args: [
      { name: 'level', labelKey: 'level', type: 'integer', required: true, min: 1, max: 10 },
      { name: 'fast', labelKey: 'fast', type: 'boolean', required: false },
    ],
  };

  it.each([[{ level: 3 }], [{ level: 1, fast: true }]])('accepts %j', (input) => {
    expect(parseArgs(declared, input)).toEqual(input);
  });

  it.each([
    [undefined],
    [null],
    [[1]],
    ['level'],
    [{ level: 3, other: 1 }],
    [{ level: '3' }],
    [{ level: Infinity }],
    [{ level: 1.5 }],
    [{ level: 0 }],
    [{ level: 11 }],
    [{ level: 3, fast: 'yes' }],
  ])('refuses %j', (input) => {
    expect(parseArgs(declared, input)).toBeNull();
  });
});
