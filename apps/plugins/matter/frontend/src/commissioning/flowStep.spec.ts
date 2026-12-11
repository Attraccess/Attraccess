import { describe, expect, it } from 'vitest';
import { flowStep } from './flowStep';

describe('flowStep', () => {
  it('starts at the code, with the Bluetooth step as its own view', () => {
    expect(flowStep(null)).toEqual({ step: 'code', view: 'code' });
    expect(flowStep(null, true)).toEqual({ step: 'code', view: 'bluetooth' });
  });
  it('gives every session and outcome its own view', () => {
    expect(flowStep({ id: 's1', state: 'running' }, true)).toEqual({ step: 'progress', view: 'progress-s1' });
    expect(flowStep({ id: 's1', state: 'failed' })).toEqual({ step: 'progress', view: 'failure-s1' });
    expect(flowStep({ id: 's1', state: 'succeeded' })).toEqual({ step: 'finish', view: 'finish-s1' });
  });
});
