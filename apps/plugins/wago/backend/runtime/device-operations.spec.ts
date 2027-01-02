import { createWagoTestStorage } from '../storage/testing';
import {
  BUSY,
  HEARTBEAT_MS,
  LEASE_MS,
  setupLock,
  WagoDeviceOperations,
  withControllerLock,
  type ControllerLock,
} from './device-operations';

const ADDRESS = setupLock('10.0.0.5');
const HOST_KEY = 'SHA256:pinned';

describe('the lock of a controller', () => {
  let table: ReturnType<typeof createWagoTestStorage>['tables']['deviceOperations'];

  beforeEach(() => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
    table = createWagoTestStorage().tables.deviceOperations;
  });
  afterEach(() => jest.useRealTimers());

  /** Work that holds the lock until `finish` is called. */
  async function working(keys = [ADDRESS, HOST_KEY]) {
    let finish!: () => void;
    const until = new Promise<void>((resolve) => (finish = resolve));
    let begun!: (lock: ControllerLock) => void;
    const beginning = new Promise<ControllerLock>((resolve) => (begun = resolve));
    const done = withControllerLock(table, { keys, limitMs: 60 * 60_000 }, async (lock) => {
      begun(lock);
      await until;
    });
    const lock = await beginning;
    return { lock, finish: () => (finish(), done) };
  }
  const attempt = (keys: string[]) => withControllerLock(table, { keys, limitMs: 60_000 }, async () => 'ran');
  const taken = async () => (await table.find({ where: { owner: { isNull: false } } })).map((row) => row.fingerprint);

  it('stays held for work that takes longer than one lease, and is free right after it', async () => {
    const { lock, finish } = await working();
    await jest.advanceTimersByTimeAsync(3 * LEASE_MS);
    await expect(lock.assertOwned()).resolves.toBeUndefined();
    await expect(attempt([HOST_KEY])).resolves.toBe(BUSY);
    expect(lock.lost()).toBe(false);
    await finish();
    await expect(attempt([HOST_KEY])).resolves.toBe('ran');
  });

  it('can be taken over from a server that stopped, once its lease ran out', async () => {
    const stopped = new WagoDeviceOperations(table);
    await stopped.acquire(HOST_KEY, 'stopped server', Date.now(), Date.now() + LEASE_MS);
    await expect(attempt([HOST_KEY])).resolves.toBe(BUSY);
    await jest.advanceTimersByTimeAsync(LEASE_MS + 1);
    await expect(attempt([HOST_KEY])).resolves.toBe('ran');
  });

  it('stops work whose controller another owner took over, and leaves it to that owner', async () => {
    const { lock, finish } = await working();
    const takenOver = { owner: 'another instance', leaseUntil: new Date(Date.now() + 10 * LEASE_MS) };
    await table.update({ fingerprint: HOST_KEY }, takenOver);
    await expect(lock.assertOwned()).rejects.toThrow('ownership lost');
    await jest.advanceTimersByTimeAsync(HEARTBEAT_MS);
    expect(lock.lost()).toBe(true);
    expect(lock.signal.aborted).toBe(true);
    await finish();
    await expect(table.get(HOST_KEY)).resolves.toMatchObject(takenOver);
    expect(await taken()).toEqual([HOST_KEY]);
  });

  it('gives the address back when the host key is taken', async () => {
    const { finish } = await working([HOST_KEY]);
    const work = jest.fn();
    await expect(withControllerLock(table, { keys: [ADDRESS, HOST_KEY], limitMs: 60_000 }, work)).resolves.toBe(BUSY);
    expect(work).not.toHaveBeenCalled();
    expect(await taken()).toEqual([HOST_KEY]);
    await finish();
  });

  it('is free again after work that failed', async () => {
    const failing = withControllerLock(table, { keys: [ADDRESS, HOST_KEY], limitMs: 60_000 }, async () => {
      throw new Error('the controller went away');
    });
    await expect(failing).rejects.toThrow('went away');
    expect(await taken()).toEqual([]);
  });
});
