import { SidecarRequestError } from '../client/errors';
import {
  ADMIN,
  createMatterHarness,
  endpoint,
  FakeMatter,
  fakeContext,
  node,
  waitFor,
  type MatterHarness,
} from '../testing/matter-harness.test-utils';
import { sidecarSession } from '../testing/commissioning-session.test-utils';

const CODE = '34970112332';

describe('commissioning, removal and sharing', () => {
  let h: MatterHarness;
  let fake: FakeMatter;
  let session = sidecarSession();

  const script = (target: FakeMatter) => {
    target.handlers['commissioning.start'] = () => (session = sidecarSession());
    target.handlers['commissioning.get'] = () => session;
    target.handlers['commissioning.cancel'] = () => {
      session = { ...session, state: 'failed', failure: { code: 'cancelled' } };
      return session;
    };
  };
  const succeed = (nodeId: string) => {
    fake.nodes.push(
      node(nodeId, {
        endpoints: [
          endpoint(0, [0x0028]),
          endpoint(1, [0x0006]),
          endpoint(2, [0x0006, 0x0039], { labelWritable: true }),
        ],
      }),
    );
    session = { ...session, state: 'succeeded', step: 'completed', nodeId };
  };
  const settled = (target: MatterHarness, id: string) =>
    waitFor(() => !['pending', 'running'].includes(target.commissioning.get(id, ADMIN.userId).state));

  beforeEach(() => {
    fake = new FakeMatter();
    script(fake);
    h = createMatterHarness({ fake });
  });
  afterEach(() => h.close());

  it('succeeds with the new device in the list and an entry that names it', async () => {
    const started = await h.commissioning.start({ setupCode: CODE }, ADMIN);
    succeed('11');
    await settled(h, started.id);
    expect(h.commissioning.get(started.id, ADMIN.userId)).toMatchObject({
      state: 'succeeded',
      nodeId: '11',
      nodeLabel: 'Plug 11',
      labelWritable: true,
      endpoints: [
        expect.objectContaining({ endpointId: 0 }),
        expect.objectContaining({ endpointId: 1, labelWritable: false }),
        expect.objectContaining({ endpointId: 2, labelWritable: true }),
      ],
    });
    expect(h.last('matter.node_commissioned')?.details).toMatchObject({
      nodeId: '11',
      uniqueId: 'U-11',
      subjectLabel: 'Plug 11 (Acme Plug, node 11)',
      attestation: 'verified',
    });
    expect(JSON.stringify(h.entries())).not.toContain(CODE);
    expect(h.gate.busy).toBe(false);
  });

  it('writes the names of the naming step to the device, once', async () => {
    const started = await h.commissioning.start({ setupCode: CODE }, ADMIN);
    succeed('11');
    await settled(h, started.id);
    await expect(
      h.commissioning.finish(started.id, ADMIN.userId, { endpoints: [{ endpointId: 1, label: 'x' }] }),
    ).rejects.toMatchObject({ status: 404 });
    await h.commissioning.finish(started.id, ADMIN.userId, {
      label: 'Saw',
      endpoints: [{ endpointId: 2, label: 'Left' }],
    });
    expect(fake.sent('nodes.label.write').map((call) => call.body)).toEqual([
      { endpointId: 0, label: 'Saw' },
      { endpointId: 2, label: 'Left' },
    ]);
    expect(h.last('matter.commissioning_finished')?.details).toMatchObject({ nameSet: true, endpointNames: 1 });
    await expect(h.commissioning.finish(started.id, ADMIN.userId, {})).rejects.toMatchObject({ status: 409 });
  });

  it('names the node a device already is', async () => {
    const started = await h.commissioning.start({ setupCode: CODE }, ADMIN);
    session = { ...session, state: 'failed', failure: { code: 'already_commissioned', existingNodeId: '5' } };
    await settled(h, started.id);
    expect(h.commissioning.get(started.id, ADMIN.userId).failure).toEqual({
      code: 'already_commissioned',
      existingNodeId: '5',
    });
    expect(h.gate.busy).toBe(false);
  });

  it('after the API crashed mid-commissioning: no lock, and the next commissioning works', async () => {
    const shared = fakeContext();
    const first = createMatterHarness({ fake, shared });
    await first.commissioning.start({ setupCode: CODE }, ADMIN);
    expect(first.gate.busy).toBe(true);
    // The process dies: nothing of the first run is closed or told. The sidecar loses its storage and ends the session.
    session = { ...session, state: 'failed', failure: { code: 'interrupted' } };
    const second = createMatterHarness({ fake, shared });
    expect(second.gate.busy).toBe(false);
    expect(await second.fabric.status()).toMatchObject({ fabric: { state: 'initialized' }, canCreateFabric: false });
    const next = await second.commissioning.start({ setupCode: CODE }, ADMIN);
    succeed('12');
    await settled(second, next.id);
    expect(second.commissioning.get(next.id, ADMIN.userId).state).toBe('succeeded');
    await first.close();
    await second.close();
  });

  it('ends an interrupted session explicitly when the sidecar reports the interruption', async () => {
    const started = await h.commissioning.start({ setupCode: CODE }, ADMIN);
    session = { ...session, state: 'failed', failure: { code: 'interrupted' } };
    await settled(h, started.id);
    expect(h.commissioning.get(started.id, ADMIN.userId).state).toBe('interrupted');
    expect(h.last('matter.commissioning_interrupted')?.details).toMatchObject({ reason: 'sidecar_restart' });
  });

  describe('a device in the fabric', () => {
    beforeEach(() => (fake.nodes = [node('5')]));

    it.each([
      ['normal' as const, 'removed_from_fabric', 'matter.node_removed_from_fabric'],
      ['force' as const, 'forgotten', 'matter.node_force_removed_from_fabric'],
    ])('leaves the list when removed (%s)', async (mode, result, action) => {
      await expect(h.removal.remove('5', { mode, confirm: true }, ADMIN)).resolves.toEqual({ nodeId: '5', result });
      expect((await h.reads.list()).nodes).toEqual([]);
      expect(h.last(action)?.details).toMatchObject({ nodeLabel: 'Plug 5', uniqueId: 'U-5', fabricId: '4242' });
    });

    it('keeps the device and says why when the removal fails', async () => {
      fake.handlers['nodes.remove'] = () => {
        throw new SidecarRequestError('No answer.', { code: 'device_unreachable' });
      };
      await expect(h.removal.remove('5', { mode: 'normal', confirm: true }, ADMIN)).rejects.toMatchObject({
        status: 409,
      });
      expect(h.last('matter.node_removal_failed')).toMatchObject({
        outcome: 'failed',
        details: { reason: 'device_unreachable', mode: 'normal' },
      });
      expect(h.gate.busy).toBe(false);
    });

    it('is shared with codes that reach no log or audit entry', async () => {
      const codes = { manualCode: '12345678901', qrCode: 'MT:ABCDEFGHIJ', expiresAt: new Date().toISOString() };
      fake.handlers['nodes.share.open'] = () => ({ nodeId: '5', ...codes });
      fake.handlers['nodes.share.revoke'] = () => ({ nodeId: '5', closed: true });
      await expect(h.sharing.open('5', {}, ADMIN)).resolves.toEqual(codes);
      await expect(h.sharing.revoke('5', ADMIN)).resolves.toEqual({ closed: true });
      expect(h.actions()).toEqual(expect.arrayContaining(['matter.node_shared', 'matter.node_share_revoked']));
      expect(JSON.stringify(h.entries())).not.toMatch(/12345678901|MT:ABC/);
    });
  });

  it('allows one fabric operation at a time', async () => {
    await h.commissioning.start({ setupCode: CODE }, ADMIN);
    await expect(h.removal.remove('5', { mode: 'normal', confirm: true }, ADMIN)).rejects.toMatchObject({
      status: 409,
    });
    await expect(h.fabric.create(undefined, ADMIN)).rejects.toMatchObject({ status: 409 });
  });
});
