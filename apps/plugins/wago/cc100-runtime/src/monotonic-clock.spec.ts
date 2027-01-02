import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { SHARED_MEMORY_DIGITAL_INPUT, SharedMemoryOnboardIo } from './io/shared-memory';
import { acquireMeasurements } from './modbus/routing/acquisition';
import { ModbusDeviceRouter } from './modbus/routing/adapter';
import { harness, onboard, snapshot } from './modbus/routing/review-regressions.test-utils';
import { rtuFrame } from './modbus/protocol/protocol';
import { QueuedModbusTransport, type SerialExchange } from './modbus/transport/transport';

const HOUR = 3_600_000;

/** NTP or an operator sets the controller's clock back while the runtime runs. */
const stepBack = () => jest.setSystemTime(Date.now() - HOUR);

describe('after the wall clock stepped back one hour', () => {
  beforeEach(() => jest.useFakeTimers({ now: Date.parse('2026-12-01T10:00:00.000Z') }));
  afterEach(() => jest.useRealTimers());

  const read = Buffer.from([3, 0, 12, 0, 1]);
  const reply = rtuFrame(1, Buffer.from([3, 2, 0, 7]));
  const connection = () => ({ ...snapshot().modbus.connections[0], reconnectMs: 1000 });

  it('meters and onboard readings are polled on schedule', async () => {
    const s = snapshot();
    s.physicalPoints.push({ id: 'onboard', hardwareProfile: '751-9301', channel: 4 });
    s.logicalChannels.push({ ...s.logicalChannels[0], id: 'onboard', physicalPointId: 'onboard' });
    const router = new ModbusDeviceRouter(onboard, () => ({ request: async () => Buffer.from([0, 7]) }));
    router.configure(s);
    const sweep = async () => {
      const ids: string[] = [];
      for await (const { channels } of acquireMeasurements(s, router)) ids.push(...channels.map(({ id }) => id));
      return ids.sort();
    };
    expect(await sweep()).toEqual(['energy-1', 'onboard']);
    stepBack();
    expect(await sweep()).toEqual([]);
    await jest.advanceTimersByTimeAsync(5000);
    expect(await sweep()).toEqual(['energy-1', 'onboard']);
  });

  it('outputs are read back on schedule and an old value is not published as current', async () => {
    const s = snapshot();
    let value = 1;
    const request = jest.fn(async () => Buffer.from([0, value]));
    const { runtime, published } = harness(s, new ModbusDeviceRouter(onboard, () => ({ request })));
    const outputs = () => published.filter(({ topic }) => topic.endsWith('/state')).at(-1)?.payload.outputs;
    await runtime.start();
    await runtime.pollModbusOutputs();
    expect(outputs()).toEqual({ output: true });

    value = 0;
    stepBack();
    await jest.advanceTimersByTimeAsync(5000);
    await runtime.pollModbusOutputs();
    expect(request).toHaveBeenCalledTimes(2);
    expect(outputs()).toEqual({ output: false });

    stepBack();
    await jest.advanceTimersByTimeAsync(10_001);
    await runtime.publishHeartbeat();
    expect(outputs()).toEqual({});
  });

  it('a bus is used again after its reconnect delay', async () => {
    const write = Buffer.from([6, 0, 12, 0, 0]);
    const exchange: SerialExchange = async (_connection, request) =>
      request[1] === 3 ? rtuFrame(1, Buffer.from([0x83, 2])) : request;
    const transport = new QueuedModbusTransport(connection(), exchange);
    await expect(transport.request(1, read)).rejects.toThrow();
    stepBack();
    const done = jest.fn();
    const writing = transport.request(1, write).then(done);
    await jest.advanceTimersByTimeAsync(1001);
    expect(done).toHaveBeenCalled();
    await writing;
  });

  it('a quarantined bus is probed and recovers', async () => {
    const exchange = jest.fn<Promise<Buffer>, []>().mockRejectedValueOnce(new Error('disturbed'));
    exchange.mockResolvedValue(reply);
    const transport = new QueuedModbusTransport(connection(), exchange, 0);
    await expect(transport.request(1, read)).rejects.toThrow('disturbed');
    stepBack();
    await jest.advanceTimersByTimeAsync(2500);
    await expect(transport.request(1, read)).resolves.toEqual(Buffer.from([0, 7]));
  });

  it('a stopped I/O helper is started again after its delay', async () => {
    const children: Array<EventEmitter & { stdout: PassThrough }> = [];
    const io = new SharedMemoryOnboardIo('/fixture', 1000, 5000, () => {
      const stdin = new PassThrough();
      const stdout = new PassThrough();
      const child = Object.assign(new EventEmitter(), { stdin, stdout, stderr: new PassThrough(), kill: () => true });
      // The first helper stops at once; its replacement answers.
      if (children.push(child) === 1) stdin.on('data', () => child.emit('close', 1));
      else stdin.on('data', () => stdout.write('V 1\n'));
      return child as never;
    });
    await expect(io.read(SHARED_MEMORY_DIGITAL_INPUT, 21)).rejects.toMatchObject({ code: 'helper' });
    stepBack();
    await jest.advanceTimersByTimeAsync(4000);
    await expect(io.read(SHARED_MEMORY_DIGITAL_INPUT, 21)).rejects.toMatchObject({ code: 'helper' });
    expect(children).toHaveLength(1);
    await jest.advanceTimersByTimeAsync(1001);
    await expect(io.read(SHARED_MEMORY_DIGITAL_INPUT, 21)).resolves.toBe(1);
  });
});
