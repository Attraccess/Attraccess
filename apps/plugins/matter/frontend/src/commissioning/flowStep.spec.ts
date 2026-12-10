import { describe, expect, it } from 'vitest';
import { flowStep } from './flowStep';

describe('flowStep', () => {
  it('gives the transport choice and the Bluetooth step views of their own, so focus moves to their headings', () => {
    expect(flowStep(null, true)).toEqual({ step: 'code', view: 'code' });
    expect(flowStep(null, true, 'transport')).toEqual({ step: 'code', view: 'transport' });
    expect(flowStep(null, true, 'bluetooth')).toEqual({ step: 'code', view: 'bluetooth' });
    expect(flowStep(null, false, 'transport')).toEqual({ step: 'prepare', view: 'prepare' });
  });

  it('keys every session and outcome by its id', () => {
    expect(flowStep({ id: 's1', state: 'running' }, true, 'bluetooth')).toEqual({
      step: 'progress',
      view: 'progress-s1',
    });
    expect(flowStep({ id: 's1', state: 'failed' }, true)).toEqual({ step: 'progress', view: 'failure-s1' });
    expect(flowStep({ id: 's1', state: 'succeeded' }, true)).toEqual({ step: 'finish', view: 'finish-s1' });
  });
});
