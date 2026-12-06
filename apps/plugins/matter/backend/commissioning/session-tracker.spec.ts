// How the plugin follows a running commissioning session by polling: its deadline, a sidecar it cannot reach and one
// that no longer knows the session. Fake timers drive the polls.
import { SidecarRequestError, SidecarUnavailableError } from '../client/errors';
import { sidecarSession } from '../testing/commissioning-session.test-utils';
import { ADMIN, createMatterHarness, FakeMatter, type MatterHarness } from '../testing/matter-harness.test-utils';

const CODE = '34970112332';
const POLL_MS = 1_000;
const MAX_MS = 10 * POLL_MS;

describe('following a commissioning session', () => {
  let h: MatterHarness;
  let fake: FakeMatter;
  let session = sidecarSession();
  /** How `commissioning.get` answers now. */
  let poll: () => unknown;

  beforeEach(() => {
    jest.useFakeTimers();
    fake = new FakeMatter();
    session = sidecarSession({ state: 'running', step: 'pase' });
    poll = () => session;
    fake.handlers['commissioning.start'] = () => session;
    fake.handlers['commissioning.get'] = () => poll();
    fake.handlers['commissioning.cancel'] = () =>
      (session = { ...session, state: 'failed', failure: { code: 'cancelled' } });
    h = createMatterHarness({ fake, timing: { pollMs: POLL_MS, maxMs: MAX_MS, maxUnreachablePolls: 3 } });
  });
  afterEach(async () => {
    jest.useRealTimers();
    await h.close();
  });

  const start = async () => (await h.commissioning.start({ setupCode: CODE }, ADMIN)).id;
  const state = (id: string) => h.commissioning.get(id, ADMIN.userId).state;
  const polls = () => fake.sent('commissioning.get').length;
  const interruptions = () =>
    h
      .entries()
      .filter((entry) => entry.action === 'matter.commissioning_interrupted')
      .map((entry) => entry.details.reason);
  const unreachable = () => {
    throw new SidecarUnavailableError('No route.');
  };

  it('ends a session that runs past its deadline as interrupted, cancels it on the sidecar and frees the gate', async () => {
    const id = await start();
    await jest.advanceTimersByTimeAsync(MAX_MS);
    expect(state(id)).toBe('running');
    expect(polls()).toBe(10);
    await jest.advanceTimersByTimeAsync(POLL_MS);
    expect(state(id)).toBe('interrupted');
    expect(interruptions()).toEqual(['timeout']);
    expect(fake.sent('commissioning.cancel').map((call) => call.params)).toEqual([{ sessionId: session.sessionId }]);
    expect(h.gate.busy).toBe(false);
    // Nothing is followed any more.
    await jest.advanceTimersByTimeAsync(10 * POLL_MS);
    expect(polls()).toBe(10);
    expect(interruptions()).toEqual(['timeout']);
  });

  it('ends a session after the polls in a row that cannot reach the sidecar, counting from the last answer', async () => {
    const id = await start();
    poll = unreachable;
    await jest.advanceTimersByTimeAsync(2 * POLL_MS);
    expect(state(id)).toBe('running');
    // One answer in between starts the count again.
    poll = () => session;
    await jest.advanceTimersByTimeAsync(POLL_MS);
    poll = unreachable;
    await jest.advanceTimersByTimeAsync(2 * POLL_MS);
    expect(state(id)).toBe('running');
    expect(interruptions()).toEqual([]);
    await jest.advanceTimersByTimeAsync(POLL_MS);
    expect(state(id)).toBe('interrupted');
    expect(interruptions()).toEqual(['connection_lost']);
    expect(h.gate.busy).toBe(false);
  });

  it('sends the cancel the sidecar could not take again once it is connected again', async () => {
    const id = await start();
    poll = unreachable;
    fake.handlers['commissioning.cancel'] = unreachable;
    await jest.advanceTimersByTimeAsync(3 * POLL_MS);
    expect(state(id)).toBe('interrupted');
    expect(fake.sent('commissioning.cancel')).toHaveLength(1);
    fake.handlers['commissioning.cancel'] = () => ({ ...session, state: 'failed', failure: { code: 'cancelled' } });
    fake.setState('degraded');
    fake.setState('connected');
    await jest.advanceTimersByTimeAsync(0);
    expect(fake.sent('commissioning.cancel').map((call) => call.params)).toEqual([
      { sessionId: session.sessionId },
      { sessionId: session.sessionId },
    ]);
    expect(interruptions()).toEqual(['connection_lost']);
  });

  it('ends a session the sidecar no longer knows as interrupted by its restart', async () => {
    const id = await start();
    poll = () => {
      throw new SidecarRequestError('Unknown session.', { code: 'not_found' });
    };
    await jest.advanceTimersByTimeAsync(POLL_MS);
    expect(state(id)).toBe('interrupted');
    expect(interruptions()).toEqual(['sidecar_restart']);
    // The sidecar has nothing left to cancel.
    expect(fake.sent('commissioning.cancel')).toEqual([]);
  });
});
