import { DeviceNodeFailure } from '../../../devices/errors';
import { ExternalEffectFailureError } from './external-effect-failure.error';
import { FlowExecutionError, flowRefusalBehind } from './flow-execution.error';

describe('flowRefusalBehind', () => {
  const refusal = new FlowExecutionError('cannot divide by zero');
  const step = (cause: unknown) =>
    new ExternalEffectFailureError('step failed', new DeviceNodeFailure('raw', 'node-failure', {}, { cause }));

  it.each([
    ['the refusal itself', refusal],
    ['a failed step around it', new ExternalEffectFailureError('step failed', refusal)],
    ['a failed device node around it', step(refusal)],
    ['a failed step of another flow around it', new ExternalEffectFailureError('outer', step(refusal))],
  ])('finds the refusal in %s', (_where, error) => {
    expect(flowRefusalBehind(error)).toBe(refusal);
  });

  it.each([
    ['a device that did not answer', step(new Error('offline'))],
    ['a step without a cause', new ExternalEffectFailureError('down', undefined)],
    ['an ordinary error', new Error(refusal.message)],
    ['something that is no error', { cause: refusal }],
    ['nothing', undefined],
  ])('finds none in %s', (_what, error) => {
    expect(flowRefusalBehind(error)).toBeNull();
  });
});
