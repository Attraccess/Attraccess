import { describe, expect, it, vi } from 'vitest';
import type { ResourceFlowLog } from '@attraccess/react-query-client';
import { collectNodeRunData, runDataOf } from './nodeRunData';

let id = 0;
const log = (entry: Partial<ResourceFlowLog> & Pick<ResourceFlowLog, 'type'>): ResourceFlowLog => ({
  id: ++id,
  nodeId: 'lamp',
  flowRunId: 'run-1',
  createdAt: `2026-12-20T10:00:0${id % 10}.000Z`,
  resourceId: 7,
  flowId: 3,
  flowName: 'Main flow',
  ...entry,
});
const started = (payload: object, entry: Partial<ResourceFlowLog> = {}) =>
  log({ type: 'node.processing.started' as ResourceFlowLog['type'], payload: JSON.stringify(payload), ...entry });
const completed = (payload: object, entry: Partial<ResourceFlowLog> = {}) =>
  log({ type: 'node.processing.completed' as ResourceFlowLog['type'], payload: JSON.stringify(payload), ...entry });
const failed = (payload: object, entry: Partial<ResourceFlowLog> = {}) =>
  log({ type: 'node.processing.failed' as ResourceFlowLog['type'], payload: JSON.stringify(payload), ...entry });

describe('collectNodeRunData', () => {
  it('takes input and output of a node from the newest test of the page', () => {
    const logs = [
      started({ input: { old: true } }, { testRunId: 'old-test' }),
      started({ input: { uid: 'A1' } }, { testRunId: 'test-2' }),
      completed({ output: { on: true } }, { testRunId: 'test-2' }),
    ];
    const data = collectNodeRunData(logs, 3, 'test-2').test.get('lamp');
    expect(data).toEqual({
      input: { uid: 'A1' },
      output: { on: true },
      at: logs[2].createdAt,
      source: 'test',
      status: 'completed',
    });
  });

  it('marks the node a "Load input data" test stopped before', () => {
    const logs = [started({ input: { uid: 'A1' }, stoppedBeforeNode: true }, { testRunId: 'test-1' })];
    expect(collectNodeRunData(logs, 3, 'test-1').test.get('lamp')).toMatchObject({
      input: { uid: 'A1' },
      source: 'loadInput',
      status: 'stopped',
    });
  });

  it('keeps the error of a failed node as its output', () => {
    const logs = [failed({ error: 'Device offline' }, { testRunId: 'test-1' })];
    expect(collectNodeRunData(logs, 3, 'test-1').test.get('lamp')).toMatchObject({
      status: 'failed',
      output: { error: 'Device offline' },
    });
  });

  it('says when a payload was cut off', () => {
    const logs = [
      log({ type: 'node.processing.started' as ResourceFlowLog['type'], payload: '{"input":{"big":"aaa…[truncated]' }),
    ];
    const data = collectNodeRunData(logs, 3, null).recorded.get('lamp');
    expect(data).toMatchObject({ source: 'recorded', inputTruncated: true });
    expect(data?.outputTruncated).toBeUndefined();
    expect(data?.input).toBeUndefined();
    expect(data?.inputText).toBe('{"big":"aaa');
  });

  it('keeps the newest recorded run of each node, and ignores other flows and node-less entries', () => {
    const logs = [
      started({ input: 1 }, { flowRunId: 'run-1' }),
      completed({ output: 1 }, { flowRunId: 'run-1' }),
      started({ input: 2 }, { flowRunId: 'run-2' }),
      started({ input: 3 }, { flowRunId: 'run-3', flowId: 99 }),
      log({ type: 'flow.start' as ResourceFlowLog['type'], nodeId: null }),
    ];
    const { recorded, test } = collectNodeRunData(logs, 3, null);
    expect(recorded.get('lamp')).toEqual({ input: 2, at: logs[2].createdAt, source: 'recorded' });
    expect(test.size).toBe(0);
  });

  it('keeps the cut of input and output apart, and forgets it in the next run', () => {
    const cut = (type: string, text: string, entry: Partial<ResourceFlowLog>) =>
      log({ type: type as ResourceFlowLog['type'], payload: `${text}…[truncated]`, ...entry });
    const firstRun = [
      cut('node.processing.started', '{"input":{"big":"aaa', { flowRunId: 'run-1' }),
      completed({ output: { on: true } }, { flowRunId: 'run-1' }),
    ];
    const first = collectNodeRunData(firstRun, 3, null).recorded.get('lamp');
    expect(first).toMatchObject({ inputTruncated: true, output: { on: true }, status: 'completed' });
    expect(first?.outputTruncated).toBeUndefined();

    const secondRun = [
      ...firstRun,
      started({ input: { small: 1 } }, { flowRunId: 'run-2' }),
      cut('node.processing.completed', '{"output":{"big":"bbb', { flowRunId: 'run-2' }),
    ];
    const second = collectNodeRunData(secondRun, 3, null).recorded.get('lamp');
    expect(second).toMatchObject({ input: { small: 1 }, outputTruncated: true, outputText: '{"big":"bbb' });
    expect(second?.inputTruncated).toBeUndefined();
    expect(second?.inputText).toBeUndefined();
  });

  it('reads the stop of a "Load input data" test whichever key comes first, also from a cut payload', () => {
    const first = [started({ stoppedBeforeNode: true, input: { uid: 'A1' } }, { testRunId: 'test-1' })];
    expect(collectNodeRunData(first, 3, 'test-1').test.get('lamp')).toMatchObject({
      input: { uid: 'A1' },
      source: 'loadInput',
      status: 'stopped',
    });

    const cut = [
      log({
        type: 'node.processing.started' as ResourceFlowLog['type'],
        payload: '{"stoppedBeforeNode":true,"input":{"big":"aaa…[truncated]',
        testRunId: 'test-2',
      }),
    ];
    expect(collectNodeRunData(cut, 3, 'test-2').test.get('lamp')).toMatchObject({
      source: 'loadInput',
      status: 'stopped',
      inputTruncated: true,
      inputText: '{"big":"aaa',
    });
  });

  it('keeps what the previous test showed of a node until the new test has data for it', () => {
    const first = [
      started({ input: { uid: 'A1' } }, { testRunId: 'test-1' }),
      completed({ output: { on: true } }, { testRunId: 'test-1' }),
      started({ input: { on: true } }, { testRunId: 'test-1', nodeId: 'door' }),
    ];
    const shown = collectNodeRunData(first, 3, 'test-1');

    // "Reload input data" of the door starts a new test: while it waits, both nodes keep what they showed.
    const waiting = collectNodeRunData(first, 3, 'test-2', shown);
    expect(waiting.test.size).toBe(0);
    expect(runDataOf(waiting, 'lamp')).toBe(shown.test.get('lamp'));
    expect(runDataOf(waiting, 'door')).toMatchObject({ input: { on: true }, source: 'test' });
    // More log entries of the new test that do not reach the door keep it as it was.
    const running = [...first, started({ input: { uid: 'B2' } }, { testRunId: 'test-2' })];
    const lampRan = collectNodeRunData(running, 3, 'test-2', waiting);
    expect(lampRan.earlierTests).toBe(waiting.earlierTests);
    expect(runDataOf(lampRan, 'lamp')).toEqual({ input: { uid: 'B2' }, at: running[3].createdAt, source: 'test' });
    expect(runDataOf(lampRan, 'door')).toMatchObject({ input: { on: true } });

    // The new test reached the door: its data replaces the old, output included.
    const loaded = [
      ...running,
      started({ input: { on: false }, stoppedBeforeNode: true }, { testRunId: 'test-2', nodeId: 'door' }),
    ];
    expect(runDataOf(collectNodeRunData(loaded, 3, 'test-2', lampRan), 'door')).toEqual({
      input: { on: false },
      at: loaded[4].createdAt,
      source: 'loadInput',
      status: 'stopped',
    });
  });

  it('drops what earlier tests showed once the newest test has finished', () => {
    const first = [
      started({ input: 1 }, { testRunId: 'test-1' }),
      started({ input: 2 }, { testRunId: 'test-1', nodeId: 'door' }),
      started({ input: 7 }, { flowRunId: 'run-7', nodeId: 'door' }),
    ];
    const shown = collectNodeRunData(first, 3, 'test-1');
    const running = [...first, started({ input: 3 }, { testRunId: 'test-2' })];
    const waiting = collectNodeRunData(running, 3, 'test-2', shown);
    expect(runDataOf(waiting, 'door')).toMatchObject({ input: 2, source: 'test' });

    // The new test finished without reaching the door: the door shows its recorded run, not the first test.
    const finished = collectNodeRunData(running, 3, 'test-2', waiting, true);
    expect(finished.earlierTests?.size).toBe(0);
    expect(runDataOf(finished, 'lamp')).toMatchObject({ input: 3, source: 'test' });
    expect(runDataOf(finished, 'door')).toMatchObject({ input: 7, source: 'recorded' });
  });

  it('keeps what a test showed across a new test that got no data, but a recorded run never replaces it', () => {
    const logs = [started({ input: 1 }, { testRunId: 'test-1' })];
    const shown = collectNodeRunData(logs, 3, 'test-1');
    const stopped = collectNodeRunData(logs, 3, 'test-2', shown);
    const again = collectNodeRunData([...logs, started({ input: 9 }, { flowRunId: 'run-9' })], 3, 'test-3', stopped);
    expect(runDataOf(again, 'lamp')).toMatchObject({ input: 1, source: 'test' });
    expect(again.recorded.get('lamp')).toMatchObject({ input: 9 });
  });

  it('parses each entry once and keeps unchanged data as it was', () => {
    const logs = [
      started({ input: 1 }, { nodeId: 'lamp' }),
      completed({ output: 1 }, { nodeId: 'lamp' }),
      started({ input: 2 }, { nodeId: 'door' }),
    ];
    const parse = vi.spyOn(JSON, 'parse');
    const first = collectNodeRunData(logs, 3, null);
    const parsedOnce = parse.mock.calls.length;

    // The same entries again: the very same result.
    expect(collectNodeRunData([...logs], 3, null, first)).toBe(first);
    // A new entry of another node: the lamp keeps its object.
    const next = collectNodeRunData([...logs, completed({ output: 2 }, { nodeId: 'door' })], 3, null, first);
    expect(next).not.toBe(first);
    expect(next.recorded.get('lamp')).toBe(first.recorded.get('lamp'));
    expect(next.recorded.get('door')).toMatchObject({ output: 2, status: 'completed' });
    // Only the new entry was parsed.
    expect(parse.mock.calls.length).toBe(parsedOnce + 1);
    parse.mockRestore();
  });
});
