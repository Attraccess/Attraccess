import { describe, expect, it } from 'vitest';
import { triggerNodeOfRun } from './triggerNodeOfRun';
import { ResourceFlowNodeDto } from '@attraccess/react-query-client';

const node = (type: string) => ({ id: type, type, position: { x: 0, y: 0 }, data: {} }) as ResourceFlowNodeDto;

describe('triggerNodeOfRun', () => {
  it('picks the trigger, not the synthetic flow.start or the newest node', () => {
    // newest-first, as rendered
    const logs = [
      { node: node('output.device.control') },
      { node: node('input.device.event') },
      { node: undefined }, // flow.start
    ];

    expect(triggerNodeOfRun(logs)?.type).toBe('input.device.event');
  });

  it('returns undefined when only flow.start has been recorded yet', () => {
    expect(triggerNodeOfRun([{ node: undefined }])).toBeUndefined();
  });
});
