import type { CommissioningSession } from '@attraccess/matter-contract';
import { SidecarRequestError, SidecarUnavailableError } from '../client/errors';
import {
  ADMIN,
  createMatterHarness,
  endpoint,
  FAST_TIMING,
  FakeMatter,
  fakeContext,
  node,
  waitFor,
  type MatterHarness,
} from '../testing/matter-harness.test-utils';
import { sidecarSession } from '../testing/commissioning-session.test-utils';

const CODE = '34970112332';

/** The sidecar's commissioning, as one process all plugin runs talk to: one session at a time, `busy` otherwise. */
class OneSessionSidecar {
  readonly sessions = new Map<string, CommissioningSession>();
  running: string | null = null;

  serve(target: FakeMatter): void {
    target.handlers['commissioning.start'] = () => {
      if (this.running) throw new SidecarRequestError('Busy.', { code: 'busy', details: { sessionId: this.running } });
      const session = sidecarSession();
      this.sessions.set(session.sessionId, session);
      this.running = session.sessionId;
      return session;
    };
    target.handlers['commissioning.get'] = ({ params }) => this.find(params?.sessionId);
    target.handlers['commissioning.cancel'] = ({ params }) => {
      const session = this.find(params?.sessionId);
      return session.state === 'pending' || session.state === 'running'
        ? this.end(session.sessionId, { state: 'failed', failure: { code: 'cancelled' } })
        : session;
    };
  }

  succeed(sessionId: string, nodeId: string): void {
    this.end(sessionId, { state: 'succeeded', step: 'completed', nodeId });
  }

  private find(sessionId: string | undefined): CommissioningSession {
    const session = sessionId === undefined ? undefined : this.sessions.get(sessionId);
    if (!session) throw new SidecarRequestError('Unknown session.', { code: 'not_found' });
    return session;
  }

  private end(sessionId: string, change: Partial<CommissioningSession>): CommissioningSession {
    const session = { ...this.find(sessionId), ...change, finishedAt: new Date().toISOString() };
    this.sessions.set(sessionId, session);
    if (this.running === sessionId) this.running = null;
    return session;
  }
}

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

  it('gives each part the matched profiles the device page shows for it', async () => {
    const started = await h.commissioning.start({ setupCode: CODE }, ADMIN);
    succeed('11');
    await settled(h, started.id);
    const { endpoints } = h.commissioning.get(started.id, ADMIN.userId);
    const detail = await h.reads.detail('11');
    expect(endpoints.map(({ endpointId, profiles }) => ({ endpointId, profiles }))).toEqual(
      detail.endpoints.map(({ endpointId, profiles }) => ({ endpointId, profiles })),
    );
    // The On/Off part matches the switch profile, so the naming step can say what it is.
    expect(endpoints.find((part) => part.endpointId === 1)?.profiles.map((profile) => profile.key)).toContain('onOff');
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

  describe('after the API crashed mid-commissioning', () => {
    afterEach(() => jest.useRealTimers());

    it('records the lost session as interrupted, leaves no lock, and the next commissioning works', async () => {
      jest.useFakeTimers();
      const sidecar = new OneSessionSidecar();
      const shared = fakeContext();
      const before = new FakeMatter();
      sidecar.serve(before);
      const first = createMatterHarness({ fake: before, shared });
      const lost = await first.commissioning.start({ setupCode: CODE }, ADMIN);
      expect(first.gate.busy).toBe(true);
      // The process dies: the first run never hears from the sidecar again, closes nothing and records nothing.
      const never = () => new Promise<never>(() => undefined);
      for (const operation of Object.keys(before.handlers)) before.handlers[operation] = never;

      const after = new FakeMatter();
      sidecar.serve(after);
      const second = createMatterHarness({ fake: after, shared });
      // The sidecar still runs the lost session and refuses any other start while it does.
      expect(sidecar.running).toBe(lost.id);
      const next = await second.commissioning.start({ setupCode: CODE }, ADMIN);
      expect(after.sent('commissioning.cancel').map((call) => call.params)).toEqual([{ sessionId: lost.id }]);
      expect(after.sent('commissioning.start')).toHaveLength(2);
      expect(sidecar.running).toBe(next.id);

      const started = shared.audit.entries.find((entry) => entry.action === 'matter.commissioning_started');
      const ended = shared.audit.entries.filter((entry) => entry.action === 'matter.commissioning_interrupted');
      expect(ended).toHaveLength(1);
      expect(ended[0]).toMatchObject({
        subject: started?.subject,
        principal: { kind: 'system' },
        details: { reason: 'plugin_restart', sessionRef: lost.id },
      });

      after.nodes.push(node('12'));
      sidecar.succeed(next.id, '12');
      await jest.advanceTimersByTimeAsync(FAST_TIMING.pollMs);
      expect(second.commissioning.get(next.id, ADMIN.userId)).toMatchObject({ state: 'succeeded', nodeId: '12' });
      expect(second.gate.busy).toBe(false);
      expect(shared.audit.entries.filter((entry) => entry.action === 'matter.commissioning_interrupted')).toHaveLength(
        1,
      );
      await second.close();
    });

    it('does not record the end twice when the first run stopped in order', async () => {
      const sidecar = new OneSessionSidecar();
      const shared = fakeContext();
      const before = new FakeMatter();
      sidecar.serve(before);
      const first = createMatterHarness({ fake: before, shared });
      await first.commissioning.start({ setupCode: CODE }, ADMIN);
      // A stop in order ends the session itself, but its cancel does not reach the sidecar.
      before.handlers['commissioning.cancel'] = () => {
        throw new SidecarUnavailableError('The connection is closing.');
      };
      await first.close();
      expect(shared.audit.entries.at(-1)?.details).toMatchObject({ reason: 'plugin_restart' });

      const after = new FakeMatter();
      sidecar.serve(after);
      const second = createMatterHarness({ fake: after, shared });
      await second.commissioning.start({ setupCode: CODE }, ADMIN);
      expect(after.sent('commissioning.start')).toHaveLength(2);
      expect(shared.audit.entries.filter((entry) => entry.action === 'matter.commissioning_interrupted')).toHaveLength(
        1,
      );
      await second.close();
    });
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

    it('never receives sharing codes over plain HTTP from another machine', async () => {
      fake.insecureTransport = true;
      fake.handlers['nodes.share.open'] = () => ({
        nodeId: '5',
        manualCode: '12345678901',
        qrCode: 'MT:X',
        expiresAt: '',
      });
      await expect(h.sharing.open('5', {}, ADMIN)).rejects.toMatchObject({
        status: 403,
        response: { code: 'insecure_transport' },
      });
      expect(fake.sent('nodes.share.open')).toEqual([]);
      expect(h.actions()).toEqual([]);
      expect(h.gate.busy).toBe(false);
    });

    describe('a share window', () => {
      const WINDOW_MS = 180_000;
      beforeEach(() => {
        jest.useFakeTimers();
        fake.handlers['nodes.share.open'] = () => ({
          nodeId: '5',
          manualCode: '12345678901',
          qrCode: 'MT:ABCDEFGHIJ',
          expiresAt: new Date(Date.now() + WINDOW_MS).toISOString(),
        });
        fake.handlers['nodes.share.revoke'] = () => ({ nodeId: '5', closed: true });
      });
      afterEach(() => jest.useRealTimers());
      const expired = () => h.entries().filter((entry) => entry.action === 'matter.node_share_expired');

      it('records its expiry by itself, as the system, naming the device', async () => {
        await h.sharing.open('5', { timeoutSec: WINDOW_MS / 1000 }, ADMIN);
        await jest.advanceTimersByTimeAsync(WINDOW_MS - 1);
        expect(expired()).toEqual([]);
        await jest.advanceTimersByTimeAsync(1);
        expect(expired()).toHaveLength(1);
        expect(expired()[0]).toMatchObject({
          principal: { kind: 'system' },
          details: { category: 'security', nodeId: '5', nodeLabel: 'Plug 5', uniqueId: 'U-5' },
        });
        expect(JSON.stringify(h.entries())).not.toMatch(/12345678901|MT:ABC/);
      });

      it('records no expiry for a window that was closed, and one for the window that replaced it', async () => {
        await h.sharing.open('5', {}, ADMIN);
        await h.sharing.revoke('5', ADMIN);
        await jest.advanceTimersByTimeAsync(WINDOW_MS);
        expect(expired()).toEqual([]);
        await h.sharing.open('5', {}, ADMIN);
        await jest.advanceTimersByTimeAsync(WINDOW_MS / 2);
        await h.sharing.open('5', {}, ADMIN);
        await jest.advanceTimersByTimeAsync(WINDOW_MS);
        expect(expired()).toHaveLength(1);
      });
    });
  });

  it('never sends a setup code over plain HTTP to another machine', async () => {
    fake.insecureTransport = true;
    await expect(h.commissioning.start({ setupCode: CODE }, ADMIN)).rejects.toMatchObject({
      status: 403,
      response: { code: 'insecure_transport' },
    });
    expect(fake.sent('commissioning.start')).toEqual([]);
    expect(h.actions()).toEqual([]);
    expect(h.gate.busy).toBe(false);
  });

  it('allows one fabric operation at a time', async () => {
    await h.commissioning.start({ setupCode: CODE }, ADMIN);
    await expect(h.removal.remove('5', { mode: 'normal', confirm: true }, ADMIN)).rejects.toMatchObject({
      status: 409,
    });
    await expect(h.fabric.create(undefined, ADMIN)).rejects.toMatchObject({ status: 409 });
  });
});
