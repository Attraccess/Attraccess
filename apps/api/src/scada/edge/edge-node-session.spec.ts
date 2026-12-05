import { EventEmitter } from 'node:events';
import { emptyDirty, type ScadaSnapshot } from '../snapshot/scada-snapshot.types';
import { encodePayload } from '../sparkplug/sparkplug-codec';
import { hostStateTopic } from '../sparkplug/sparkplug-topics';
import { decode } from '../testing/scada-host.test-fixture';
import { EdgeNodeSession, forLog, type EdgeNodeSessionOptions } from './edge-node-session';

/** Records what the session publishes; `connect` happens when the test says so. */
class FakeClient extends EventEmitter {
  connected = true;
  readonly published: { topic: string; payload: Buffer }[] = [];
  /** The broker refuses the subscriptions with this. */
  subscribeError: Error | null = null;
  /** Holds a publish until the returned promise settles. */
  hold: (topic: string) => Promise<void> | undefined = () => undefined;
  async subscribeAsync() {
    if (this.subscribeError) throw this.subscribeError;
    return [];
  }
  async publishAsync(topic: string, payload: Buffer) {
    await this.hold(topic);
    this.published.push({ topic, payload });
  }
  async endAsync() {
    this.connected = false;
  }
  /** Like mqtt.js, an end of a connected client closes it. */
  end() {
    if (!this.connected) return;
    this.connected = false;
    this.emit('close');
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

  const start = ({
    client = new FakeClient(),
    ...options
  }: Partial<EdgeNodeSessionOptions> & { client?: FakeClient } = {}) => {
    const session = new EdgeNodeSession({
      address: { groupId: 'g', edgeNodeId: 'n' },
      primaryHostId: null,
      bdSeq: 7,
      broker: { url: 'mqtt://unused', options: {} },
      source: { full: async () => snapshot(), partial: async () => snapshot() },
      connect: () => client as never,
      logger: { log: () => undefined, warn: () => undefined, error: () => undefined },
      coalesceMs: 0,
      birthValuesDelayMs: 0,
      onStatus: () => undefined,
      onClosed: () => undefined,
      ...options,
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
      source: {
        full: async () => {
          await read;
          return stale;
        },
        partial: async () => snapshot(),
      },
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
    const { session, messages } = start({ source: { full: async () => snapshot(), partial } });
    await settle();
    await change(session);
    expect(session.status.lastError).toBe('database away');
    await change(session);

    expect(messages().at(-1)?.type).toBe('DDATA');
    expect(partial.mock.calls[1][0]).toMatchObject({ resourceIds: new Set([1]) });
    await session.stop();
  });

  /** A source whose `full` read number `blocked` (1-based) waits until the test releases it. */
  const blockingSource = (blocked: number) => {
    let calls = 0;
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    const full = jest.fn(async () => {
      calls += 1;
      if (calls === blocked) await held;
      return snapshot();
    });
    return { source: { full, partial: async () => snapshot() }, release: () => release() };
  };

  describe('ending a session during a birth', () => {
    it('sends the NDEATH when stopped during a rebirth', async () => {
      const { source } = blockingSource(2);
      const { session, messages } = start({ source });
      await settle();
      session.rebirth();
      await settle();

      await session.stop();

      expect(messages().map((message) => message.type)).toEqual(['NBIRTH', 'DBIRTH', 'NDEATH']);
    });

    it('sends the NDEATH when stopped between the NBIRTH and the end of the first birth', async () => {
      const client = new FakeClient();
      client.hold = (topic) => (topic.includes('/DBIRTH/') ? new Promise<void>(() => undefined) : undefined);
      const { session, messages } = start({ client });
      await settle();

      await session.stop();

      expect(messages().map((message) => message.type)).toEqual(['NBIRTH', 'NDEATH']);
    });

    it('sends no NDEATH when stopped before anything was announced', async () => {
      const { source } = blockingSource(1);
      const { session, messages } = start({ source });
      await settle();

      await session.stop();

      expect(messages()).toEqual([]);
    });

    it('ends the session when the primary host goes offline during the birth', async () => {
      const onClosed = jest.fn();
      const { source } = blockingSource(1);
      const { client } = start({ source, primaryHostId: 'scada', onClosed });
      const state = (online: boolean) =>
        client.emit('message', hostStateTopic('scada'), Buffer.from(JSON.stringify({ online, timestamp: Date.now() })));
      await settle();
      state(true);
      await settle();

      state(false);
      await settle();

      expect(onClosed).toHaveBeenCalledTimes(1);
      expect(client.connected).toBe(false);
    });
  });

  it('ends a connection whose subscriptions the broker refused, keeping the reason', async () => {
    const onClosed = jest.fn();
    const client = new FakeClient();
    client.subscribeError = new Error('Subscribe error: Not authorized');
    const { session } = start({ client, onClosed });
    await settle();

    expect(onClosed).toHaveBeenCalledTimes(1);
    expect(client.connected).toBe(false);
    expect(session.status).toMatchObject({ state: 'disconnected', lastError: 'Subscribe error: Not authorized' });
  });

  describe('rebirth requests', () => {
    const counting = () => {
      const full = jest.fn(async () => snapshot());
      return { full, source: { full, partial: async () => snapshot() } };
    };

    it('answers the first at once and merges the ones within the minimum interval into one later birth', async () => {
      const { full, source } = counting();
      const { session } = start({ source, rebirthMinIntervalMs: 100 });
      await settle();
      session.rebirth();
      await settle();
      expect(full).toHaveBeenCalledTimes(2);

      session.rebirth();
      session.rebirth();
      await settle();
      session.rebirth();
      await settle();
      expect(full).toHaveBeenCalledTimes(2);

      await new Promise((resolve) => setTimeout(resolve, 120));
      await settle();
      expect(full).toHaveBeenCalledTimes(3);
      await session.stop();
    });

    it('follows a birth that already sent its NBIRTH with another one, and ignores requests after a stop', async () => {
      const { full, source } = counting();
      const client = new FakeClient();
      let releaseDbirth!: () => void;
      let holdNext = true;
      client.hold = (topic) => {
        if (!topic.includes('/DBIRTH/') || !holdNext) return undefined;
        holdNext = false;
        return new Promise<void>((resolve) => (releaseDbirth = resolve));
      };
      const { session } = start({ client, source, rebirthMinIntervalMs: 0 });
      await settle();
      expect(full).toHaveBeenCalledTimes(1);

      // The host missed part of the running birth and asks again.
      session.rebirth();
      releaseDbirth();
      await settle();
      expect(full).toHaveBeenCalledTimes(2);

      await session.stop();
      session.rebirth();
      await settle();
      expect(full).toHaveBeenCalledTimes(2);
    });

    it('does not delay a birth for a changed node metric set', async () => {
      const { full } = counting();
      let node = new Map();
      const { session } = start({
        source: { full, partial: async () => ({ ...snapshot(), node }) },
        rebirthMinIntervalMs: 60_000,
      });
      await settle();
      session.rebirth();
      await settle();

      node = new Map([['Extra', { name: 'Extra', type: 'Int32' as const, value: 1 }]]);
      session.markDirty({ ...emptyDirty(), resourceIds: new Set([1]) });
      await settle();

      expect(full).toHaveBeenCalledTimes(3);
      await session.stop();
    });
  });

  describe('values after births', () => {
    const metric = (name: string, value: number | string | null, type: 'Int32' | 'String' = 'Int32') => ({
      name,
      type,
      value,
    });
    const full = (devices: string[]): ScadaSnapshot => ({
      node: new Map([
        ['Info/Name', metric('Info/Name', 'Workshop', 'String')],
        ['Info/Owner', metric('Info/Owner', null, 'String')],
      ]),
      devices: new Map(devices.map((id) => [id, new Map([['Value', metric('Value', value)]])])),
      completePrefixes: [],
    });
    const summary = (received: ReturnType<typeof decode>[]) =>
      received.map(({ type, device, seq }) => `${type}${device ? ` ${device}` : ''} ${seq}`);
    const values = (received: ReturnType<typeof decode>) =>
      Object.fromEntries([...received.metrics.values()].map((m) => [m.name, m.value]));

    it('sends NDATA without bdSeq and one DDATA per device after the births, with the same values', async () => {
      const { session, messages } = start({
        publishValuesAfterBirth: true,
        source: { full: async () => full(['resource-1', 'resource-2']), partial: async () => full([]) },
      });
      await settle();

      const received = messages();
      expect(summary(received)).toEqual([
        'NBIRTH 0',
        'DBIRTH resource-1 1',
        'DBIRTH resource-2 2',
        'NDATA 3',
        'DDATA resource-1 4',
        'DDATA resource-2 5',
      ]);
      const [nbirth, dbirth, , ndata, ddata] = received;
      expect(nbirth.metrics.has('bdSeq')).toBe(true);
      expect(ndata.metrics.has('bdSeq')).toBe(false);
      const nodeValues = values(nbirth);
      delete nodeValues.bdSeq;
      expect(values(ndata)).toEqual(nodeValues);
      expect(ndata.metrics.get('Info/Owner')?.value).toBeNull();
      expect(values(ddata)).toEqual(values(dbirth));
      expect(session.status.state).toBe('connected');
      await session.stop();
    });

    it('sends the values again after a rebirth, with the sequence starting over', async () => {
      const { client, session, messages } = start({ publishValuesAfterBirth: true });
      await settle();
      client.published.length = 0;

      session.rebirth();
      await settle();

      expect(summary(messages())).toEqual(['NBIRTH 0', 'DBIRTH resource-1 1', 'DDATA resource-1 2']);
      await session.stop();
    });

    it.each([
      {
        on: true,
        sent: [
          'DBIRTH resource-2 3',
          'DDATA resource-2 4',
          'DDEATH resource-2 5',
          'DBIRTH resource-2 6',
          'DDATA resource-2 7',
        ],
      },
      { on: false, sent: ['DBIRTH resource-2 2', 'DDEATH resource-2 3', 'DBIRTH resource-2 4'] },
    ])('follows a device birth outside the full birth with its values only when on (on: $on)', async ({ on, sent }) => {
      const one = new Map([['Value', metric('Value', 1)]]);
      let devices = new Map([['resource-1', one]]);
      const read = async (): Promise<ScadaSnapshot> => ({
        node: new Map(),
        devices: new Map(devices),
        completePrefixes: [],
      });
      const { client, session, messages } = start({
        publishValuesAfterBirth: on,
        source: { full: read, partial: read },
      });
      const marked = async () => {
        session.markDirty({ ...emptyDirty(), resourceIds: new Set([1]) });
        await settle();
      };
      await settle();
      client.published.length = 0;

      devices = new Map([
        ['resource-1', one],
        ['resource-2', new Map([['Value', metric('Value', 2)]])],
      ]);
      await marked();
      devices = new Map([
        ['resource-1', one],
        [
          'resource-2',
          new Map([
            ['Value', metric('Value', 2)],
            ['Extra', metric('Extra', 3)],
          ]),
        ],
      ]);
      await marked();

      const received = messages();
      expect(summary(received)).toEqual(sent);
      if (on) {
        expect(values(received[1])).toEqual({ Value: 2 });
        expect(values(received[4])).toEqual({ Value: 2, Extra: 3 });
      }
      await session.stop();
    });

    it('publishes a change marked during the birth after the values', async () => {
      let release!: () => void;
      const read = new Promise<void>((resolve) => (release = resolve));
      const { session, messages } = start({
        publishValuesAfterBirth: true,
        source: {
          full: async () => {
            const stale = snapshot();
            await read;
            return stale;
          },
          partial: async () => snapshot(),
        },
      });
      await settle();
      await change(session);
      release();
      await settle();
      await settle();

      expect(summary(messages())).toEqual([
        'NBIRTH 0',
        'DBIRTH resource-1 1',
        'DDATA resource-1 2',
        'DDATA resource-1 3',
      ]);
      expect(messages()[3].metrics.get('Value')?.value).toBe(value);
      await session.stop();
    });

    it('keeps the sequence valid when the values cross 255', async () => {
      const ids = Array.from({ length: 200 }, (_, i) => `resource-${i}`);
      const { session, messages } = start({
        publishValuesAfterBirth: true,
        source: { full: async () => full(ids), partial: async () => full(ids) },
      });
      await settle();
      await settle();

      const received = messages();
      expect(received).toHaveLength(1 + 200 + 1 + 200);
      expect(received.map((message) => message.seq)).toEqual(received.map((_, i) => i % 256));
      expect(received[256]).toMatchObject({ type: 'DDATA', device: 'resource-54', seq: 0 });
      await session.stop();
    });

    it('sends nothing more when stopped during the values, but the NDEATH', async () => {
      const client = new FakeClient();
      client.hold = (topic) => (topic.includes('/NDATA/') ? new Promise<void>(() => undefined) : undefined);
      const { session, messages } = start({
        client,
        publishValuesAfterBirth: true,
        source: { full: async () => full(['resource-1']), partial: async () => full([]) },
      });
      await settle();

      await session.stop();

      expect(messages().map((message) => message.type)).toEqual(['NBIRTH', 'DBIRTH', 'NDEATH']);
      expect(session.status.lastBirthAt).toBeNull();
    });

    describe('with a wait before the values', () => {
      // Fake timers: the wait ends only when a test advances the clock past it.
      const wait = 60_000;
      const tick = () => jest.advanceTimersByTimeAsync(5);
      const pastWait = () => jest.advanceTimersByTimeAsync(wait + 5);

      beforeEach(() => jest.useFakeTimers());
      afterEach(() => jest.useRealTimers());

      it('sends the values only after the wait, and a change marked during it after them', async () => {
        const { session, messages } = start({ publishValuesAfterBirth: true, birthValuesDelayMs: wait });
        await tick();
        expect(summary(messages())).toEqual(['NBIRTH 0', 'DBIRTH resource-1 1']);
        expect(session.status.state).not.toBe('connected');

        value += 1;
        session.markDirty({ ...emptyDirty(), resourceIds: new Set([1]) });
        await tick();
        expect(messages()).toHaveLength(2);
        await jest.advanceTimersByTimeAsync(wait - 100);
        expect(messages()).toHaveLength(2);
        await pastWait();

        expect(summary(messages())).toEqual([
          'NBIRTH 0',
          'DBIRTH resource-1 1',
          'DDATA resource-1 2',
          'DDATA resource-1 3',
        ]);
        expect(messages()[3].metrics.get('Value')?.value).toBe(value);
        expect(session.status.state).toBe('connected');
        await session.stop();
      });

      it('does not wait after a rebirth on the same connection', async () => {
        const { client, session, messages } = start({ publishValuesAfterBirth: true, birthValuesDelayMs: wait });
        await tick();
        await pastWait();
        client.published.length = 0;

        session.rebirth();
        await tick();

        expect(summary(messages())).toEqual(['NBIRTH 0', 'DBIRTH resource-1 1', 'DDATA resource-1 2']);
        await session.stop();
      });

      it('answers a rebirth requested during the wait with a full birth right after the values', async () => {
        const { session, messages } = start({ publishValuesAfterBirth: true, birthValuesDelayMs: wait });
        await tick();
        expect(summary(messages())).toEqual(['NBIRTH 0', 'DBIRTH resource-1 1']);

        session.rebirth();
        await tick();
        expect(messages()).toHaveLength(2);
        await pastWait();

        expect(summary(messages())).toEqual([
          'NBIRTH 0',
          'DBIRTH resource-1 1',
          'DDATA resource-1 2',
          'NBIRTH 0',
          'DBIRTH resource-1 1',
          'DDATA resource-1 2',
        ]);
        await session.stop();
      });

      it('ends the wait when stopped and sends only the NDEATH after the births', async () => {
        const { session, messages } = start({ publishValuesAfterBirth: true, birthValuesDelayMs: wait });
        await tick();

        await session.stop();
        await tick();

        expect(messages().map((message) => message.type)).toEqual(['NBIRTH', 'DBIRTH', 'NDEATH']);
        expect(session.status.lastBirthAt).toBeNull();
      });
    });

    it('sends only the births when switched off', async () => {
      const { session, messages } = start({
        publishValuesAfterBirth: false,
        source: { full: async () => full(['resource-1']), partial: async () => full(['resource-1']) },
      });
      await settle();
      session.rebirth();
      await settle();

      expect(summary(messages())).toEqual(['NBIRTH 0', 'DBIRTH resource-1 1', 'NBIRTH 0', 'DBIRTH resource-1 1']);
      await session.stop();
    });
  });

  describe('ignored commands', () => {
    const nodeCommand = (names: string[]) =>
      encodePayload({ timestamp: 0, metrics: names.map((name) => ({ name, type: 'Boolean', value: true })) });

    it('logs at most one line per minute, without control characters, and counts the others', async () => {
      const log = jest.fn();
      const { client, session } = start({ logger: { log, warn: log, error: log } });
      await settle();
      const now = Date.now();
      const clock = jest.spyOn(Date, 'now').mockReturnValue(now);
      try {
        for (let i = 0; i < 3; i += 1) {
          client.emit('message', `spBv1.0/g/DCMD/n/${'\u0007device'.repeat(500)}`, Buffer.alloc(0));
        }
        client.emit('message', 'spBv1.0/g/NCMD/n', nodeCommand(Array.from({ length: 1000 }, (_, i) => `m${i}\n`)));
        expect(log).toHaveBeenCalledTimes(1);
        const [line] = log.mock.calls[0] as [string];
        expect(line.length).toBeLessThan(250);
        expect([...line].every((char) => char >= ' ')).toBe(true);

        clock.mockReturnValue(now + 60_000);
        client.emit('message', 'spBv1.0/g/NCMD/n', nodeCommand(Array.from({ length: 1000 }, (_, i) => `m${i}\n`)));
        expect(log).toHaveBeenCalledTimes(2);
        expect(log.mock.calls[1][0]).toBe(
          'Ignored 1000 node commands, the first "m0": only Node Control/Rebirth = true is handled ' +
            '(and 3 more ignored command messages since the last line)',
        );
      } finally {
        clock.mockRestore();
      }
      await session.stop();
    });

    it('shortens untrusted text for the log', () => {
      expect(forLog('a\u0000b\u001bc\u007fd\u0085e')).toBe('abcde');
      expect(forLog('x'.repeat(150))).toBe(`${'x'.repeat(100)}…`);
    });
  });
});
