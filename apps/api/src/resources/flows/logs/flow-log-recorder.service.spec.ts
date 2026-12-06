import { FlowLogRecorderService } from './flow-log-recorder.service';
import { ResourceFlowLogType } from '../dto/flow-log.dto';

describe('FlowLogRecorderService', () => {
  let service: FlowLogRecorderService;

  const OWNER = { resourceId: 7 };
  const entry = (resourceId: number | null = 7, flowId = 1) => ({
    flowRunId: 'run-1',
    nodeId: 'node-1',
    resourceId,
    flowId,
    type: ResourceFlowLogType.NODE_PROCESSING_STARTED,
    payload: () => ({ input: { hello: 'world' } }),
  });

  beforeEach(() => {
    service = new FlowLogRecorderService();
  });

  afterEach(() => {
    service.onModuleDestroy();
    jest.restoreAllMocks();
  });

  it('drops logs while no recording is active, without serializing the payload', () => {
    const payload = jest.fn(() => ({ big: 'object' }));

    service.record({ ...entry(), payload });

    expect(payload).not.toHaveBeenCalled();
    expect(service.getLogs(OWNER).logs).toHaveLength(0);
    expect(service.getLogs(OWNER).recording.isRecording).toBe(false);
  });

  it('keepAlive starts a 15 minute recording when none is active', () => {
    const now = Date.now();
    jest.spyOn(Date, 'now').mockReturnValue(now);

    const status = service.keepAlive(OWNER);
    service.record(entry());

    expect(status.isRecording).toBe(true);
    expect(status.startedAt.getTime()).toBe(now);
    expect(status.expiresAt.getTime()).toBe(now + 15 * 60_000);
    expect(service.getLogs(OWNER).logs).toHaveLength(1);
    expect(JSON.parse(service.getLogs(OWNER).logs[0].payload)).toEqual({ input: { hello: 'world' } });
  });

  it('only records for the owner being recorded', () => {
    service.keepAlive(OWNER);

    service.record(entry(8));

    expect(service.getLogs({ resourceId: 8 }).logs).toHaveLength(0);
  });

  it('keepAlive extends an active recording and keeps its start time and logs', () => {
    const start = Date.now();
    jest.spyOn(Date, 'now').mockReturnValue(start);
    service.keepAlive(OWNER);
    service.record(entry());

    jest.spyOn(Date, 'now').mockReturnValue(start + 10 * 60_000);
    const status = service.keepAlive(OWNER);

    expect(status.startedAt.getTime()).toBe(start);
    expect(status.expiresAt.getTime()).toBe(start + 25 * 60_000);
    expect(service.getLogs(OWNER).logs).toHaveLength(1);
  });

  it('keepAlive never moves the expiry backwards', () => {
    const start = Date.now();
    jest.spyOn(Date, 'now').mockReturnValue(start);
    service.keepAlive(OWNER);

    // A clock that went backwards must not shorten the recording.
    jest.spyOn(Date, 'now').mockReturnValue(start - 5 * 60_000);
    const status = service.keepAlive(OWNER);

    expect(status.expiresAt.getTime()).toBe(start + 15 * 60_000);
  });

  it('keepAlive on an expired recording starts a new, empty one', () => {
    const start = Date.now();
    jest.spyOn(Date, 'now').mockReturnValue(start);
    service.keepAlive(OWNER);
    service.record(entry());

    const later = start + 16 * 60_000;
    jest.spyOn(Date, 'now').mockReturnValue(later);
    const status = service.keepAlive(OWNER);

    expect(status.startedAt.getTime()).toBe(later);
    expect(status.expiresAt.getTime()).toBe(later + 15 * 60_000);
    expect(service.getLogs(OWNER).logs).toHaveLength(0);
  });

  it('stops recording and discards logs once no renewal arrives for 15 minutes', () => {
    const start = Date.now();
    jest.spyOn(Date, 'now').mockReturnValue(start);
    service.keepAlive(OWNER);
    service.record(entry());

    jest.spyOn(Date, 'now').mockReturnValue(start + 15 * 60_000);

    expect(service.isRecording(OWNER)).toBe(false);
    expect(service.getLogs(OWNER).logs).toHaveLength(0);
  });

  it('reading the status or the logs never starts a recording', () => {
    service.getStatus(OWNER);
    service.getLogs(OWNER);

    expect(service.isRecording(OWNER)).toBe(false);
  });

  it('reading the status or the logs never extends an active recording', () => {
    const start = Date.now();
    jest.spyOn(Date, 'now').mockReturnValue(start);
    service.keepAlive(OWNER);

    jest.spyOn(Date, 'now').mockReturnValue(start + 10 * 60_000);
    service.getStatus(OWNER);
    service.getLogs(OWNER);

    expect(service.getStatus(OWNER).expiresAt.getTime()).toBe(start + 15 * 60_000);
  });

  it('gives entries ids above those of an earlier API process', () => {
    const earlier = new FlowLogRecorderService();
    earlier.keepAlive(OWNER);
    earlier.record(entry());
    const earlierId = earlier.getLogs(OWNER).logs[0].id;
    earlier.onModuleDestroy();

    jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 1_000);
    const restarted = new FlowLogRecorderService();
    restarted.keepAlive(OWNER);
    restarted.record(entry());

    expect(restarted.getLogs(OWNER).logs[0].id).toBeGreaterThan(earlierId);
    restarted.onModuleDestroy();
  });

  it('keeps all flows of an owner in one recording and narrows the logs to the flows asked for', () => {
    service.keepAlive(OWNER);

    service.record(entry(7, 1));
    service.record(entry(7, 2));

    expect(service.getLogs(OWNER).logs.map((log) => log.flowId)).toEqual([1, 2]);
    expect(service.getLogs(OWNER, [2]).logs.map((log) => log.flowId)).toEqual([2]);
  });

  it('records global flows under their own recording', () => {
    service.keepAlive({ resourceId: null });

    service.record(entry(null, 5));
    service.record(entry(7, 1));

    expect(service.getLogs({ resourceId: null }).logs.map((log) => log.flowId)).toEqual([5]);
    expect(service.getLogs(OWNER).logs).toHaveLength(0);
  });

  it('publishes recorded logs to the flow stream', () => {
    const received: unknown[] = [];
    service.subjectFor(OWNER).subscribe((event) => received.push(event));
    service.keepAlive(OWNER);

    service.record(entry());

    expect(received).toHaveLength(1);
  });

  it('keeps the entries of a quiet flow when a busy flow of the same owner fills its buffer', () => {
    service.keepAlive(OWNER);
    service.record(entry(7, 1));
    for (let i = 0; i < 2500; i++) service.record(entry(7, 2));

    expect(service.getLogs(OWNER, [1]).logs).toHaveLength(1);
    // A flow keeps its newest 2000 entries.
    expect(service.getLogs(OWNER, [2]).logs).toHaveLength(2000);
    const all = service.getLogs(OWNER).logs;
    expect(all).toHaveLength(2001);
    expect(all.map((log) => log.id)).toEqual([...all.map((log) => log.id)].sort((a, b) => a - b));
  });

  it('caps a recording over all its flows by dropping the oldest entries of the busiest flow', () => {
    service.keepAlive(OWNER);
    service.record(entry(7, 1));
    for (let flowId = 2; flowId <= 7; flowId++) {
      for (let i = 0; i < 2000; i++) service.record(entry(7, flowId));
    }

    expect(service.getLogs(OWNER).logs).toHaveLength(10_000);
    expect(service.getLogs(OWNER, [1]).logs).toHaveLength(1);
  });
});
