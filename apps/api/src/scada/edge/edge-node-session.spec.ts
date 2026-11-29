import { EventEmitter } from 'node:events';
import { emptyDirty, type ScadaSnapshot } from '../snapshot/scada-snapshot.types';
import { decode } from '../testing/scada-host.test-fixture';
import { EdgeNodeSession } from './edge-node-session';

/** Records what the session publishes; `connect` happens when the test says so. */
class FakeClient extends EventEmitter {
  connected = true;
  readonly published: { topic: string; payload: Buffer }[] = [];
  async subscribeAsync() {
    return [];
  }
  async publishAsync(topic: string, payload: Buffer) {
    this.published.push({ topic, payload });
  }
  async endAsync() {
    this.connected = false;
  }
  end() {
    this.connected = false;
  }
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

describe('EdgeNodeSession', () => {
  let value = 0;
  const device = () => new Map([['Value', { name: 'Value', type: 'Int32' as const, value }]]);
  const snapshot = (): ScadaSnapshot => ({
    node: new Map(),
    devices: new Map([['resource-1', device()]]),
    completePrefixes: [],
  });

  const start = (source = { full: async () => snapshot(), partial: async () => snapshot() }) => {
    const client = new FakeClient();
    const session = new EdgeNodeSession({
      address: { groupId: 'g', edgeNodeId: 'n' },
      primaryHostId: null,
      bdSeq: 7,
      broker: { url: 'mqtt://unused', options: {} },
      source,
      connect: () => client as never,
      logger: { log: () => undefined, warn: () => undefined, error: () => undefined },
      coalesceMs: 0,
      onStatus: () => undefined,
      onClosed: () => undefined,
    });
    session.start();
    client.emit('connect');
    const messages = () => client.published.map(({ topic, payload }) => decode(topic, payload));
    return { client, session, messages };
  };

  const change = async (session: EdgeNodeSession) => {
    value += 1;
    session.markDirty({ ...emptyDirty(), resourceIds: new Set([1]) });
    await settle();
  };

  it('counts every message after the NBIRTH and wraps after 255', async () => {
    const { session, messages } = start();
    await settle();
    for (let i = 0; i < 260; i += 1) await change(session);

    const sequence = messages().map((message) => message.seq);
    expect(sequence).toEqual(Array.from({ length: 262 }, (_, i) => i % 256));
    await session.stop();
  }, 60_000);

  it('sends the NDEATH itself on stop and nothing after it', async () => {
    const { client, session, messages } = start();
    await settle();
    await session.stop();
    await change(session);
    session.rebirth();
    await settle();

    expect(messages().map((message) => message.type)).toEqual(['NBIRTH', 'DBIRTH', 'NDEATH']);
    expect(messages()[2].seq).toBeNull();
    expect(client.connected).toBe(false);
  });

  it('gives a reason for a connection that closes without an error', () => {
    const { client, session } = start();

    client.emit('close');

    expect(session.status).toMatchObject({
      state: 'disconnected',
      lastError: 'The connection to the broker closed without an error message',
    });
  });

  it("keeps the broker's own error when the connection closes", () => {
    const { client, session } = start();

    client.emit('error', new Error('Connection refused: Not authorized'));
    client.emit('close');

    expect(session.status.lastError).toBe('Connection refused: Not authorized');
  });

  it('publishes a change that arrives while the birth is still being read', async () => {
    let release!: () => void;
    const read = new Promise<void>((resolve) => (release = resolve));
    const stale = snapshot();
    const { session, messages } = start({
      full: async () => {
        await read;
        return stale;
      },
      partial: async () => snapshot(),
    });
    await settle();
    await change(session);
    release();
    await settle();
    await settle();

    expect(messages().map((message) => message.type)).toEqual(['NBIRTH', 'DBIRTH', 'DDATA']);
    await session.stop();
  });

  it('keeps a change whose read failed for the next flush', async () => {
    const partial = jest
      .fn<Promise<ScadaSnapshot>, [unknown]>()
      .mockRejectedValueOnce(new Error('database away'))
      .mockImplementation(async () => snapshot());
    const { session, messages } = start({ full: async () => snapshot(), partial });
    await settle();
    await change(session);
    expect(session.status.lastError).toBe('database away');
    await change(session);

    expect(messages().at(-1)?.type).toBe('DDATA');
    expect(partial.mock.calls[1][0]).toMatchObject({ resourceIds: new Set([1]) });
    await session.stop();
  });
});
