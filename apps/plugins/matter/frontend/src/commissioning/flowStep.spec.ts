import { describe, expect, it } from 'vitest';
import { flowStep } from './flowStep';

describe('flowStep', () => {
  it('gives the Bluetooth step a view of its own, so focus moves to its heading', () => {
    expect(flowStep(null, true)).toEqual({ step: 'code', view: 'code' });
    expect(flowStep(null, true, true)).toEqual({ step: 'code', view: 'bluetooth' });
    expect(flowStep(null, false, true)).toEqual({ step: 'prepare', view: 'prepare' });
  });

  it('keys every session and outcome by its id', () => {
    expect(flowStep({ id: 's1', state: 'running' }, true, true)).toEqual({
      step: 'progress',
      view: 'progress-s1',
    });
    expect(flowStep({ id: 's1', state: 'failed' }, true)).toEqual({ step: 'progress', view: 'failure-s1' });
    expect(flowStep({ id: 's1', state: 'succeeded' }, true)).toEqual({ step: 'finish', view: 'finish-s1' });
  });
});
