import { EventEmitter } from 'node:events';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DECOMMISSION_MARKER, endSession, shutdownPolicy, shutdownRuntime } from './shutdown';

describe('shutdownRuntime', () => {
  it('ends the client after the disconnect policies, also when they fail', async () => {
    const calls: string[] = [];
    const errors: unknown[] = [];
    await shutdownRuntime(
      async () => {
        await new Promise((resolve) => setTimeout(resolve, 5));
        calls.push('disconnected');
      },
      async () => {
        calls.push('ended');
      },
      (error) => errors.push(error),
    );
    await shutdownRuntime(
      () => Promise.reject(new Error('read-only state volume')),
      async () => {
        calls.push('ended');
      },
      (error) => errors.push(error),
    );
    expect(calls).toEqual(['disconnected', 'ended', 'ended']);
    expect(errors).toHaveLength(1);
  });

  it('ends the client when the disconnect policies do not finish in time', async () => {
    let ended = false;
    await shutdownRuntime(
      () => new Promise<void>(() => undefined),
      async () => {
        ended = true;
      },
      () => undefined,
      5,
    );
    expect(ended).toBe(true);
  });

  it('finishes before a runtime or client exists', async () => {
    await expect(shutdownRuntime(undefined, undefined, () => undefined)).resolves.toBeUndefined();
  });

  it('switches every output off only when the removal marked the state directory', () => {
    const directory = mkdtempSync(join(tmpdir(), 'wago-shutdown-'));
    try {
      const policies = { disconnect: 'disconnect', decommission: 'decommission' };
      const statePath = join(directory, 'state.json');
      expect(shutdownPolicy(statePath, policies)).toBe('disconnect');
      writeFileSync(join(directory, DECOMMISSION_MARKER), '');
      expect(shutdownPolicy(statePath, policies)).toBe('decommission');
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});

describe('endSession', () => {
  /** Behaves like mqtt.js: a clean end waits until every QoS 1 message is acknowledged. */
  class FakeClient extends EventEmitter {
    connected = true;
    disconnecting = false;
    outgoing: Record<number, unknown> = {};
    readonly ends: boolean[] = [];
    readonly removed: number[] = [];
    end(force: boolean, cb: () => void) {
      this.ends.push(force);
      if (this.disconnecting) return cb();
      this.disconnecting = true;
      if (!force && Object.keys(this.outgoing).length) this.once('outgoingEmpty', cb);
      else cb();
    }
    removeOutgoingMessage(id: number) {
      this.removed.push(id);
      delete this.outgoing[id];
      return this;
    }
  }
  const asClient = (client: FakeClient) => client as unknown as Parameters<typeof endSession>[0];

  afterEach(() => jest.useRealTimers());

  it('ends cleanly once the broker acknowledges the outstanding messages', async () => {
    jest.useFakeTimers();
    const client = new FakeClient();
    client.outgoing = { 7: {} };
    const ending = endSession(asClient(client), 3000);
    await jest.advanceTimersByTimeAsync(100);
    client.outgoing = {};
    client.emit('outgoingEmpty');
    await ending;
    expect(client.ends).toEqual([false]);
  });

  it('drops unacknowledged messages and closes the socket when the broker never answers', async () => {
    jest.useFakeTimers();
    const client = new FakeClient();
    client.outgoing = { 7: {}, 8: {} };
    const ending = endSession(asClient(client), 3000);
    await jest.advanceTimersByTimeAsync(2999);
    expect(client.ends).toEqual([false]);
    await jest.advanceTimersByTimeAsync(1);
    await ending;
    expect(client.ends).toEqual([false, true]);
    expect(client.removed).toEqual([7, 8]);
    expect(client.listenerCount('outgoingEmpty')).toBe(0);
  });

  it('closes a session without a connection at once, so no DISCONNECT is queued for the next one', async () => {
    const client = new FakeClient();
    client.connected = false;
    await endSession(asClient(client));
    expect(client.ends).toEqual([true]);
  });
});
