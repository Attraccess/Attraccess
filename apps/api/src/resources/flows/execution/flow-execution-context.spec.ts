import { FlowExecutionContext } from './flow-execution-context';
import type { FlowExecutionOptions } from './flow-execution.types';

describe('what a node is told about its run', () => {
  const told = (options: FlowExecutionOptions) =>
    new FlowExecutionContext({} as never, {} as never).buildExecutionContext('run', undefined, options);

  it('says whether somebody only tries the flow, and whether a door was opened', () => {
    expect(told({})).toMatchObject({ isTestRun: false, opensDoor: false, originAttemptId: undefined });
    expect(told({ testRun: {} as never })).toMatchObject({ isTestRun: true });
    expect(told({ opensDoor: true })).toMatchObject({ opensDoor: true });
  });

  it('names the session change the run started for, also after links left its resource', () => {
    expect(told({ lifecycleAttemptId: 'a' }).originAttemptId).toBe('a');
    expect(told({ linkOrigin: { resourceId: 1, lifecycleAttemptId: 'a' } })).toMatchObject({
      originAttemptId: 'a',
      lifecycleAttemptId: undefined,
    });
  });
});
