import {
  bareHost,
  firstReachable,
  LookupSlots,
  MIN_ADDRESS_TIMEOUT_MS,
  openTcp,
  type OpenTcp,
} from './mqtt-connection-test.network';
import { startTestBroker, type TestBroker } from './mqtt-test-broker.test-fixture';

/** TEST-NET-1: an address that never answers here, faked so the test does not depend on the network. */
const SILENT = '192.0.2.1';
const open: OpenTcp = (host, port, signal) =>
  host === SILENT ? new Promise(() => undefined) : openTcp(host, port, signal);

describe('connection test network steps', () => {
  describe('firstReachable', () => {
    let broker: TestBroker;

    beforeEach(async () => {
      broker = await startTestBroker();
    });

    afterEach(() => broker.close());

    it('gives an address that never answers only its share, so the next one is still tried', async () => {
      const started = Date.now();
      const reached = await firstReachable(
        [SILENT, '127.0.0.1'],
        broker.port,
        4_000,
        new AbortController().signal,
        open,
      );

      expect(reached).toBe('127.0.0.1');
      expect(Date.now() - started).toBeGreaterThanOrEqual(1_900);
      expect(Date.now() - started).toBeLessThan(3_500);
    });

    it('gives each address at least the minimum time', async () => {
      const started = Date.now();
      const failure = await firstReachable(
        [SILENT, SILENT],
        broker.port,
        1_000,
        new AbortController().signal,
        open,
      ).catch((error: Error) => error);

      expect((failure as Error).message).toContain('ETIMEDOUT');
      expect(Date.now() - started).toBeGreaterThanOrEqual(2 * MIN_ADDRESS_TIMEOUT_MS - 50);
    });

    it('reports the error of the first address when none answers', async () => {
      const closed = await firstReachable(['127.0.0.1'], 1, 1_000, new AbortController().signal).catch(
        (error: Error) => error,
      );
      expect((closed as Error).message).toContain('ECONNREFUSED');
    });
  });

  describe('LookupSlots', () => {
    it('hands out at most its slots and frees one only when the lookup in it settles', async () => {
      const slots = new LookupSlots(2);
      const first = slots.take();
      const second = slots.take();
      expect(first).not.toBeNull();
      expect(second).not.toBeNull();
      expect(slots.take()).toBeNull();

      let settle: () => void = () => undefined;
      const lookup = new Promise<void>((resolve) => (settle = resolve));
      void first?.occupy(lookup);
      // The test gave up on the lookup: the slot stays taken while the lookup holds a thread.
      first?.release();
      expect(slots.take()).toBeNull();

      settle();
      await lookup;
      await Promise.resolve();
      const third = slots.take();
      expect(third).not.toBeNull();
      expect(slots.take()).toBeNull();

      second?.release();
      second?.release();
      expect(slots.take()).not.toBeNull();
      expect(slots.take()).toBeNull();
    });

    it('frees the slot of a lookup that fails', async () => {
      const slots = new LookupSlots(1);
      await slots
        .take()
        ?.occupy(Promise.reject(new Error('ENOTFOUND')))
        .catch(() => undefined);
      await Promise.resolve();
      expect(slots.take()).not.toBeNull();
    });
  });

  it('takes the brackets off an IPv6 address only', () => {
    expect(bareHost('[::1]')).toBe('::1');
    expect(bareHost('::1')).toBe('::1');
    expect(bareHost('broker.example')).toBe('broker.example');
  });
});
