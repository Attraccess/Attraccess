import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ModbusDeviceRouter } from '../modbus/routing/adapter';
import { harness, MemoryStore } from '../modbus/routing/review-regressions.test-utils';
import type { Snapshot } from '../runtime';
import { WriteAdmissionError, type WriteAdmission } from '../runtime/types';
import { Cc100OnboardIoAdapter } from './adapters';
import { SHARED_MEMORY_DIGITAL_INPUT, SharedMemoryOnboardIo } from './shared-memory';
import { block, descriptorWord, DO1, DO1_STATUS, LOCK_GRANT, LOCK_REQUEST, setWord } from './shared-memory.test-utils';

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('command expiry on the 751-9402', () => {
  const point = { id: 'relay', hardwareProfile: '751-9301' as const, channel: 0 };
  let directory: string;
  let path: string;
  let io: SharedMemoryOnboardIo;
  let adapter: Cc100OnboardIoAdapter;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'wago-shm-expiry-'));
    path = join(directory, 'onboard');
    await writeFile(path, block());
    io = new SharedMemoryOnboardIo(path, 5000);
    adapter = new Cc100OnboardIoAdapter(undefined, io);
    // Start the helper, so the times below measure lock waits only.
    await io.read(SHARED_MEMORY_DIGITAL_INPUT, 21);
  });
  afterEach(async () => {
    await setWord(path, LOCK_GRANT, 4);
    await io.release().catch(() => undefined);
    await rm(directory, { recursive: true, force: true });
  });

  const expiringIn = (ms: number): WriteAdmission => {
    const expiresAt = Date.now() + ms;
    return Object.assign(
      () => {
        if (Date.now() >= expiresAt) throw new WriteAdmissionError('expired');
      },
      { expiresAt },
    );
  };
  const output = async () => descriptorWord(await readFile(path), DO1, 0x18);

  it('refuses a write that expired behind another request', async () => {
    await setWord(path, LOCK_GRANT, 0);
    const reading = io.read(SHARED_MEMORY_DIGITAL_INPUT, 21);
    const writing = expect(adapter.write(point, true, expiringIn(200))).rejects.toMatchObject({ code: 'expired' });
    await wait(400);
    await setWord(path, LOCK_GRANT, 4);
    await reading;
    await writing;
    expect(await output()).toBe(0);
    expect(descriptorWord(await readFile(path), DO1, 0x0c) & 0x80).toBe(0);
  });

  it('checks the admission again when the write leaves the queue, also for reasons the helper cannot know', async () => {
    await setWord(path, LOCK_GRANT, 0);
    const reading = io.read(SHARED_MEMORY_DIGITAL_INPUT, 21);
    let ended = false;
    const writing = expect(
      adapter.write(point, true, () => {
        if (ended) throw new WriteAdmissionError('outage_ended');
      }),
    ).rejects.toMatchObject({ code: 'outage_ended' });
    await wait(100);
    ended = true;
    await setWord(path, LOCK_GRANT, 4);
    await reading;
    await writing;
    expect(await output()).toBe(0);
  });

  it('refuses a write that expired while the helper waited for the lock, and keeps serving', async () => {
    await setWord(path, LOCK_GRANT, 0);
    const writing = adapter.write(point, true, expiringIn(200));
    const rejected = expect(writing).rejects.toBeInstanceOf(WriteAdmissionError);
    await wait(400);
    await setWord(path, LOCK_GRANT, 4);
    await rejected;
    expect(await output()).toBe(0);
    // The terminal was not switched to output mode either.
    expect(descriptorWord(await readFile(path), DO1, 0x0c) & 0x80).toBe(0);
    expect((await readFile(path)).readUInt32LE(LOCK_REQUEST)).toBe(1);

    await adapter.write(point, true, expiringIn(30_000));
    expect(await output()).toBe(1);
  });

  it('refuses a write that expired while the terminal switched to output mode', async () => {
    await setWord(path, DO1_STATUS, 1); // The coprocessor has not acknowledged the output mode yet.
    const rejected = expect(adapter.write(point, true, expiringIn(200))).rejects.toMatchObject({ code: 'expired' });
    await wait(400);
    await setWord(path, DO1_STATUS, 3);
    await rejected;
    expect(await output()).toBe(0);
    expect((await readFile(path)).readUInt32LE(LOCK_REQUEST)).toBe(1);
  });

  it('never refuses a write without an expiry, however long it waited', async () => {
    await adapter.write(point, true);
    await setWord(path, LOCK_GRANT, 0);
    const writing = adapter.write(point, false);
    await wait(400);
    await setWord(path, LOCK_GRANT, 4);
    await writing;
    expect(await output()).toBe(0);
  });

  it('rejects the command as expired, releases its ID and leaves the output certain', async () => {
    const snapshot: Snapshot = {
      version: 1,
      physicalPoints: [point],
      logicalChannels: [
        {
          id: 'output',
          physicalPointId: 'relay',
          profile: 'generic-digital-output',
          capabilities: ['output'],
          disconnectPolicy: { mode: 'hold' },
        },
      ],
    };
    const { runtime, store, published } = harness(snapshot, new ModbusDeviceRouter(adapter), new MemoryStore(snapshot));
    await runtime.start();
    await setWord(path, LOCK_GRANT, 0);
    const receiving = runtime.receiveCommand(
      Buffer.from(
        JSON.stringify({
          id: 'late',
          channelId: 'output',
          action: 'set',
          value: true,
          expectedConfigurationRevision: 1,
          expiresAt: new Date(Date.now() + 300).toISOString(),
        }),
      ),
    );
    await wait(600);
    await setWord(path, LOCK_GRANT, 4);
    await receiving;
    expect(published.filter(({ topic }) => topic.endsWith('/acknowledgements')).at(-1)?.payload).toMatchObject({
      status: 'rejected',
      code: 'expired',
    });
    expect(store.saved).toMatchObject({ commandIds: [], outputs: {}, uncertainOutputChannelIds: [] });
    expect(await output()).toBe(0);
  });
});
