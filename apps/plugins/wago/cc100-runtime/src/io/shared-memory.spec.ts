import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  SHARED_MEMORY_DIGITAL_INPUT,
  SHARED_MEMORY_DIGITAL_OUTPUT,
  SHARED_MEMORY_IO_OWNER,
  SHARED_MEMORY_PROGRAM,
  SharedMemoryIoError,
  SharedMemoryOnboardIo,
} from './shared-memory';
import { Cc100OnboardIoAdapter } from './adapters';
import { block, descriptorWord } from './shared-memory.test-utils';

describe('SharedMemoryOnboardIo (751-9402 coprocessor protocol)', () => {
  let directory: string;
  let path: string;
  let io: SharedMemoryOnboardIo | undefined;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'wago-shm-'));
    path = join(directory, 'onboard');
  });
  afterEach(async () => {
    await io?.release().catch(() => undefined);
    io = undefined;
    await rm(directory, { recursive: true, force: true });
  });

  it('reads X12 inputs and claims the write permission', async () => {
    const memory = block();
    memory.writeUInt32LE(1, 0xb4 + 2 * 56 + 0x18); // DI3 high
    await writeFile(path, memory);
    io = new SharedMemoryOnboardIo(path, 5000);
    await expect(io.read(SHARED_MEMORY_DIGITAL_INPUT, 23)).resolves.toBe(1);
    await expect(io.read(SHARED_MEMORY_DIGITAL_INPUT, 21)).resolves.toBe(0);
    expect((await readFile(path)).readUInt32LE(0x18)).toBe(SHARED_MEMORY_IO_OWNER);
  });

  it('switches X5 DIO1 to output before writing it, and hands it back as input on release', async () => {
    await writeFile(path, block());
    io = new SharedMemoryOnboardIo(path, 5000);
    await io.write(9, true);
    let memory = await readFile(path);
    expect(descriptorWord(memory, 8, 0x18)).toBe(1);
    expect(descriptorWord(memory, 8, 0x0c) & 0x80).toBe(0x80);
    await expect(io.read(SHARED_MEMORY_DIGITAL_OUTPUT, 9)).resolves.toBe(1);
    await io.write(9, false);
    expect(descriptorWord(await readFile(path), 8, 0x18)).toBe(0);
    await io.release();
    memory = await readFile(path);
    expect(descriptorWord(memory, 8, 0x0c) & 0x80).toBe(0);
    expect(memory.readUInt32LE(0x18)).toBe(0);
    // The lock is released after every request.
    expect(memory.readUInt32LE(0x2c)).toBe(1);
  });

  it('refuses a block whose write permission another program holds', async () => {
    await writeFile(path, block({ owner: 0x1234 }));
    io = new SharedMemoryOnboardIo(path, 5000);
    await expect(io.write(9, true)).rejects.toMatchObject({ code: 'busy' });
    expect(descriptorWord(await readFile(path), 8, 0x18)).toBe(0);
  });

  it('refuses an unknown protocol version', async () => {
    await writeFile(path, block({ version: 2 }));
    io = new SharedMemoryOnboardIo(path, 5000);
    await expect(io.read(SHARED_MEMORY_DIGITAL_INPUT, 21)).rejects.toMatchObject({ code: 'protocol' });
  });

  it('reports a channel fault and an unknown channel', async () => {
    await writeFile(path, block({ fault: true }));
    io = new SharedMemoryOnboardIo(path, 5000);
    await expect(io.write(9, true)).rejects.toMatchObject({ code: 'fault' });
    await expect(io.read(SHARED_MEMORY_DIGITAL_INPUT, 99)).rejects.toMatchObject({ code: 'channel' });
    // The helper keeps serving after request errors.
    await expect(io.read(SHARED_MEMORY_DIGITAL_INPUT, 21)).resolves.toBe(0);
  });

  it('gives up when the coprocessor does not grant the lock', async () => {
    await writeFile(path, block({ lockGrant: 0 }));
    io = new SharedMemoryOnboardIo(path, 8000);
    const error = await io.read(SHARED_MEMORY_DIGITAL_INPUT, 21).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(SharedMemoryIoError);
    expect(error).toMatchObject({ code: 'lock' });
  }, 15000);

  it('fails requests when the helper cannot start and recovers on the next request', async () => {
    io = new SharedMemoryOnboardIo(join(directory, 'missing'), 5000, 0);
    await expect(io.read(SHARED_MEMORY_DIGITAL_INPUT, 21)).rejects.toMatchObject({ code: 'helper' });
    await writeFile(join(directory, 'missing'), block());
    await expect(io.read(SHARED_MEMORY_DIGITAL_INPUT, 21)).resolves.toBe(0);
  });

  it('writes nothing to a block another program holds, even before the coprocessor is ready', async () => {
    const original = block({ owner: 0x1234, hostState: 0 });
    await writeFile(path, original);
    io = new SharedMemoryOnboardIo(path, 5000);
    await expect(io.read(SHARED_MEMORY_DIGITAL_INPUT, 21)).rejects.toMatchObject({ code: 'busy' });
    await expect(io.release()).resolves.toBeUndefined();
    expect(await readFile(path)).toEqual(original);
  });

  it('does not start a helper per request while the block is busy', async () => {
    await writeFile(path, block({ owner: 0x1234 }));
    let started = 0;
    io = new SharedMemoryOnboardIo(path, 5000, 60_000, (device) => {
      started++;
      return spawn('python3', ['-c', SHARED_MEMORY_PROGRAM, device], { stdio: ['pipe', 'pipe', 'pipe'] });
    });
    for (let i = 0; i < 3; i++)
      await expect(io.read(SHARED_MEMORY_DIGITAL_INPUT, 21)).rejects.toMatchObject({ code: 'busy' });
    expect(started).toBe(1);
  });

  it('hands back terminals an earlier helper switched to output, also without a running helper', async () => {
    await writeFile(path, block());
    const earlier = new SharedMemoryOnboardIo(path, 5000);
    await earlier.write(9, true);
    await earlier.write(10, true);
    // The earlier runtime stops without releasing (crash or update); a new one is told to remove the controller.
    (earlier as unknown as { stop(): void }).stop();
    io = new SharedMemoryOnboardIo(path, 5000);
    await io.release();
    const memory = await readFile(path);
    expect(descriptorWord(memory, 8, 0x0c) & 0x80).toBe(0);
    expect(descriptorWord(memory, 9, 0x0c) & 0x80).toBe(0);
    expect(memory.readUInt32LE(0x18)).toBe(0);
    // Nothing is served after the release, so no helper claims the write permission again.
    await expect(io.read(SHARED_MEMORY_DIGITAL_INPUT, 21)).rejects.toMatchObject({ code: 'helper' });
    expect((await readFile(path)).readUInt32LE(0x18)).toBe(0);
  });

  it('keeps the write permission when the coprocessor does not grant the lock for the release', async () => {
    // An earlier helper held the block, so outputs it switched may still be in output mode.
    await writeFile(path, block({ owner: SHARED_MEMORY_IO_OWNER, lockGrant: 0 }));
    io = new SharedMemoryOnboardIo(path, 8000);
    await expect(io.release()).rejects.toMatchObject({ code: 'lock' });
    expect((await readFile(path)).readUInt32LE(0x18)).toBe(SHARED_MEMORY_IO_OWNER);
  }, 15000);

  it('gives back a write permission it claimed itself and used for no output, also without the lock', async () => {
    await writeFile(path, block({ lockGrant: 0 }));
    io = new SharedMemoryOnboardIo(path, 8000);
    await expect(io.release()).resolves.toBeUndefined();
    expect((await readFile(path)).readUInt32LE(0x18)).toBe(0);
  }, 15000);

  it('does not report a request error once the helper has stopped', async () => {
    await writeFile(path, block({ fault: true }));
    io = new SharedMemoryOnboardIo(path, 5000, 60_000);
    await expect(io.write(9, true)).rejects.toMatchObject({ code: 'fault' });
    (io as unknown as { stop(): void }).stop();
    await expect(io.read(SHARED_MEMORY_DIGITAL_INPUT, 21)).rejects.toMatchObject({ code: 'helper' });
  });

  it('drives configuration-v1 DO1 and DI1 of the 751-9402 through the onboard adapter', async () => {
    const memory = block();
    memory.writeUInt32LE(1, 0xb4 + 0x18); // X12 DI1 high
    await writeFile(path, memory);
    io = new SharedMemoryOnboardIo(path, 5000);
    const adapter = new Cc100OnboardIoAdapter(undefined, io);
    await adapter.checkAvailability();
    const point = (channel: number) => ({ id: `p${channel}`, hardwareProfile: '751-9301', channel }) as never;
    await adapter.write(point(0), true);
    expect(descriptorWord(await readFile(path), 8, 0x18)).toBe(1);
    await expect(adapter.read(point(0))).resolves.toBe(true);
    await expect(adapter.read(point(4))).resolves.toBe(true);
    await expect(adapter.read(point(5))).resolves.toBe(false);
  });
});
