import { describe, expect, it } from 'vitest';
import type { ResourceFlowLog } from '@attraccess/react-query-client';
import { collectNodeRunData } from './nodeRunData';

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
    expect(data).toMatchObject({ source: 'recorded', truncated: true });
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
});
