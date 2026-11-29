import { QueuedModbusTransport, type SerialExchange } from './transport';
import { rtuFrame } from '../protocol/protocol';
import { RTU_RETRY_QUIET_MAX_MS } from './contracts';

describe('RTU bus recovery after a quarantining failure (injected exchange, no device)', () => {
  let bus = 0;
  const connection = () => ({
    id: 'serial',
    transport: 'rtu' as const,
    path: `/dev/recovery-fixture-${++bus}`,
    baudRate: 19200,
    parity: 'even' as const,
    stopBits: 1 as const,
    timeoutMs: 25,
    reconnectMs: 0,
    queueLimit: 2,
  });
  const read = Buffer.from([3, 0, 12, 0, 1]);
  const readReply = rtuFrame(1, Buffer.from([3, 2, 0, 99]));
  const write = Buffer.from([6, 0, 1, 0, 1]);
  const writeReply = rtuFrame(1, write);
  const hang: SerialExchange = (_c, _r, signal) =>
    new Promise((_, reject) => signal?.addEventListener('abort', () => reject(new Error('aborted'))));

  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('resumes reads once a probe read succeeds after the quiet period', async () => {
    const serial = jest.fn<ReturnType<SerialExchange>, Parameters<SerialExchange>>().mockImplementationOnce(hang);
    serial.mockResolvedValue(readReply);
    const transport = new QueuedModbusTransport(connection(), serial, 0);
    const first = transport.request(1, read).catch((e: Error) => e);
    await jest.advanceTimersByTimeAsync(25);
    expect(await first).toEqual(expect.objectContaining({ code: 'modbus_rtu_quarantined' }));
    await expect(transport.request(1, read)).rejects.toThrow('quarantin');
    expect(serial).toHaveBeenCalledTimes(1);

    await jest.advanceTimersByTimeAsync(50);
    expect(serial).toHaveBeenCalledTimes(2); // the probe
    await expect(transport.request(1, read)).resolves.toEqual(Buffer.from([0, 99]));
  });

  it('keeps failing fast and backs off while probes fail, then recovers', async () => {
    const serial = jest.fn<ReturnType<SerialExchange>, Parameters<SerialExchange>>().mockImplementationOnce(hang);
    serial.mockRejectedValueOnce(new Error('meter off')).mockResolvedValue(readReply);
    const transport = new QueuedModbusTransport(connection(), serial, 0);
    const first = transport.request(1, read).catch((e: Error) => e);
    await jest.advanceTimersByTimeAsync(25);
    await first;

    await jest.advanceTimersByTimeAsync(50); // first probe fails
    expect(serial).toHaveBeenCalledTimes(2);
    await expect(transport.request(1, read)).rejects.toThrow('quarantin');
    await jest.advanceTimersByTimeAsync(99); // backoff doubled to 100ms
    expect(serial).toHaveBeenCalledTimes(2);
    await jest.advanceTimersByTimeAsync(1);
    expect(serial).toHaveBeenCalledTimes(3);
    await expect(transport.request(1, read)).resolves.toBeDefined();
  });

  it('uses corrected serial framing to recover a failed read after configuration changes', async () => {
    const c = connection();
    const serial = jest.fn<ReturnType<SerialExchange>, Parameters<SerialExchange>>((settings, request, signal) =>
      settings.parity === 'even' ? Promise.resolve(readReply) : hang(settings, request, signal),
    );
    const broken = new QueuedModbusTransport({ ...c, parity: 'none' }, serial, 0);
    const first = broken.request(1, read).catch((e: Error) => e);
    await jest.advanceTimersByTimeAsync(25);
    expect(await first).toEqual(expect.objectContaining({ code: 'modbus_rtu_quarantined' }));

    const corrected = new QueuedModbusTransport(c, serial, 0);
    await expect(corrected.request(1, read)).rejects.toThrow('quarantin');
    expect(serial).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(50);
    expect(serial.mock.calls[1][0].parity).toBe('even');
    await expect(corrected.request(1, read)).resolves.toEqual(Buffer.from([0, 99]));
  });

  it('rejects a probe reply from the wrong unit and stays quarantined', async () => {
    const serial = jest.fn<ReturnType<SerialExchange>, Parameters<SerialExchange>>().mockImplementationOnce(hang);
    serial.mockResolvedValue(rtuFrame(2, Buffer.from([3, 2, 0, 99])));
    const transport = new QueuedModbusTransport(connection(), serial, 0);
    const first = transport.request(1, read).catch((e: Error) => e);
    await jest.advanceTimersByTimeAsync(25);
    await first;
    await jest.advanceTimersByTimeAsync(50);
    expect(serial).toHaveBeenCalledTimes(2);
    await expect(transport.request(1, read)).rejects.toThrow('quarantin');
  });

  it('honors the corrected timeout quiet period without letting obsolete reads replace recovery', async () => {
    const c = connection();
    const serial = jest.fn<ReturnType<SerialExchange>, Parameters<SerialExchange>>().mockImplementationOnce(hang);
    serial.mockResolvedValue(readReply);
    const broken = new QueuedModbusTransport({ ...c, parity: 'none' }, serial, 0);
    const first = broken.request(1, read).catch((e: Error) => e);
    await jest.advanceTimersByTimeAsync(25);
    await first;

    const corrected = new QueuedModbusTransport({ ...c, timeoutMs: 100 }, serial, 0);
    await expect(corrected.request(1, read)).rejects.toThrow('quarantin');
    await expect(broken.request(1, read, () => false)).rejects.toThrow('quarantin');
    await jest.advanceTimersByTimeAsync(199);
    expect(serial).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(1);
    expect(serial.mock.calls[1][0]).toEqual(expect.objectContaining({ parity: 'even', timeoutMs: 100 }));
    await expect(corrected.request(1, read)).resolves.toBeDefined();
  });

  it('never self-recovers after a failed write, which may have reached the device', async () => {
    const serial = jest.fn<ReturnType<SerialExchange>, Parameters<SerialExchange>>().mockImplementationOnce(hang);
    serial.mockResolvedValue(writeReply);
    const transport = new QueuedModbusTransport(connection(), serial, 0);
    const first = transport.request(1, write).catch((e: Error) => e);
    await jest.advanceTimersByTimeAsync(25);
    expect(await first).toEqual(expect.objectContaining({ code: 'modbus_rtu_quarantined' }));
    await expect(transport.request(1, read)).rejects.toThrow('quarantin');
    await jest.advanceTimersByTimeAsync(10 * 60_000);
    expect(serial).toHaveBeenCalledTimes(1);
    await expect(transport.request(1, read)).rejects.toThrow('quarantin');
  });

  describe('a single disturbed read', () => {
    /** Runs the retry's quiet period and any timeout. */
    const settle = () => jest.advanceTimersByTimeAsync(200);

    it.each([
      { failure: 'a lost reply', first: hang },
      { failure: 'a corrupted reply', first: (async () => Buffer.from([1, 3, 2, 0, 99, 0, 0])) as SerialExchange },
      {
        failure: 'a serial error',
        first: (async () => Promise.reject(new Error('serial read timeout'))) as SerialExchange,
      },
    ])('is retried once after $failure instead of quarantining the bus', async ({ first }) => {
      const serial = jest.fn<ReturnType<SerialExchange>, Parameters<SerialExchange>>().mockImplementationOnce(first);
      serial.mockResolvedValue(readReply);
      const transport = new QueuedModbusTransport(connection(), serial);
      const reading = transport.request(1, read);
      await settle();
      await expect(reading).resolves.toEqual(Buffer.from([0, 99]));
      expect(serial).toHaveBeenCalledTimes(2);
    });

    it('waits a quiet period before the retry, so a late reply cannot be taken for its answer', async () => {
      const serial = jest.fn<ReturnType<SerialExchange>, Parameters<SerialExchange>>().mockImplementationOnce(hang);
      serial.mockResolvedValue(readReply);
      const reading = new QueuedModbusTransport(connection(), serial).request(1, read);
      await jest.advanceTimersByTimeAsync(25 + 24);
      expect(serial).toHaveBeenCalledTimes(1);
      await jest.advanceTimersByTimeAsync(1);
      await expect(reading).resolves.toBeDefined();
    });

    it('keeps the quiet period short when the connection allows long timeouts and reconnect delays', async () => {
      const serial = jest
        .fn<ReturnType<SerialExchange>, Parameters<SerialExchange>>()
        .mockRejectedValueOnce(new Error('serial read timeout'))
        .mockResolvedValue(readReply);
      const transport = new QueuedModbusTransport({ ...connection(), timeoutMs: 5000, reconnectMs: 60_000 }, serial);
      const reading = transport.request(1, read);
      await jest.advanceTimersByTimeAsync(RTU_RETRY_QUIET_MAX_MS - 1);
      expect(serial).toHaveBeenCalledTimes(1);
      await jest.advanceTimersByTimeAsync(1);
      await expect(reading).resolves.toEqual(Buffer.from([0, 99]));
      expect(serial).toHaveBeenCalledTimes(2);
    });

    it('quarantines without a retry when the configuration changes after the failed attempt', async () => {
      let current = true;
      const serial = jest
        .fn<ReturnType<SerialExchange>, Parameters<SerialExchange>>()
        .mockImplementationOnce(async () => {
          current = false;
          throw new Error('serial read timeout');
        })
        .mockResolvedValue(readReply);
      const transport = new QueuedModbusTransport(connection(), serial);
      const reading = transport.request(1, read, () => current).catch((e: Error) => e);
      await settle();
      expect(await reading).toEqual(expect.any(Error));
      expect(serial).toHaveBeenCalledTimes(1);
      await expect(transport.request(1, read)).rejects.toThrow('quarantin');
    });

    it('honours a larger retry count', async () => {
      const serial = jest
        .fn<ReturnType<SerialExchange>, Parameters<SerialExchange>>()
        .mockImplementationOnce(hang)
        .mockImplementationOnce(hang)
        .mockResolvedValue(readReply);
      const reading = new QueuedModbusTransport(connection(), serial, 2).request(1, read);
      await jest.advanceTimersByTimeAsync(4 * 25);
      await expect(reading).resolves.toEqual(Buffer.from([0, 99]));
      expect(serial).toHaveBeenCalledTimes(3);
    });

    it('recovers through a probe after the read and its retry both failed', async () => {
      const serial = jest
        .fn<ReturnType<SerialExchange>, Parameters<SerialExchange>>()
        .mockImplementationOnce(hang)
        .mockImplementationOnce(hang)
        .mockResolvedValue(readReply);
      const transport = new QueuedModbusTransport(connection(), serial);
      const first = transport.request(1, read).catch((e: Error) => e);
      // Attempt, quiet period, retry: 3 × 25 ms.
      await jest.advanceTimersByTimeAsync(75);
      expect(await first).toEqual(expect.objectContaining({ code: 'modbus_rtu_quarantined' }));
      expect(serial).toHaveBeenCalledTimes(2);
      await expect(transport.request(1, read)).rejects.toThrow('quarantin');
      await jest.advanceTimersByTimeAsync(50);
      expect(serial).toHaveBeenCalledTimes(3); // the probe
      await expect(transport.request(1, read)).resolves.toEqual(Buffer.from([0, 99]));
    });

    it('quarantines the bus when the retry fails too', async () => {
      const serial = jest.fn<ReturnType<SerialExchange>, Parameters<SerialExchange>>(hang);
      const transport = new QueuedModbusTransport(connection(), serial);
      const reading = transport.request(1, read).catch((e: Error) => e);
      await jest.advanceTimersByTimeAsync(75);
      expect(await reading).toEqual(expect.objectContaining({ code: 'modbus_rtu_quarantined' }));
      expect(serial).toHaveBeenCalledTimes(2);
    });

    it('quarantines without a retry when the failed exchange never releases the bus', async () => {
      const serial = jest.fn<ReturnType<SerialExchange>, Parameters<SerialExchange>>(
        () => new Promise<Buffer>(() => undefined),
      );
      const reading = new QueuedModbusTransport(connection(), serial).request(1, read).catch((e: Error) => e);
      await settle();
      expect(await reading).toEqual(expect.objectContaining({ code: 'modbus_rtu_quarantined' }));
      expect(serial).toHaveBeenCalledTimes(1);
    });

    it('never retries a write', async () => {
      const serial = jest.fn<ReturnType<SerialExchange>, Parameters<SerialExchange>>().mockImplementationOnce(hang);
      serial.mockResolvedValue(writeReply);
      const writing = new QueuedModbusTransport(connection(), serial).request(1, write).catch((e: Error) => e);
      await settle();
      expect(await writing).toEqual(expect.objectContaining({ code: 'modbus_rtu_quarantined' }));
      expect(serial).toHaveBeenCalledTimes(1);
    });

    it('does not retry a valid exception reply', async () => {
      const serial = jest.fn<ReturnType<SerialExchange>, Parameters<SerialExchange>>(async () =>
        rtuFrame(1, Buffer.from([0x83, 2])),
      );
      await expect(new QueuedModbusTransport(connection(), serial).request(1, read)).rejects.toThrow();
      expect(serial).toHaveBeenCalledTimes(1);
    });
  });
});
