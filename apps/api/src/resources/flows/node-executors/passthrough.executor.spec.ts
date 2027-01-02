import { Logger } from '@nestjs/common';
import { FlowNodeRecord, ResourceFlowNodeType } from '@attraccess/application-models';
import { PassthroughExecutor } from './passthrough.executor';

describe('PassthroughExecutor', () => {
  let executor: PassthroughExecutor;

  const node = {
    id: 'n1',
    type: ResourceFlowNodeType.INPUT_BUTTON,
    resourceId: 1,
    data: {},
  } as unknown as FlowNodeRecord;

  beforeEach(() => {
    jest.spyOn(Logger.prototype, 'debug').mockImplementation(() => undefined);
    jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    executor = new PassthroughExecutor();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('returns the input as the payload by identity (same reference)', async () => {
    const input = { foo: 'bar', nested: { a: 1 } };

    const result = await executor.execute(node, input);

    expect(result).toEqual({ payload: input });
    expect(result.payload).toBe(input);
    expect(result.outputHandle).toBeUndefined();
  });

  it('ignores the node argument', async () => {
    const input = { value: 42 };

    const result = await executor.execute(undefined as unknown as FlowNodeRecord, input);

    expect(result.payload).toBe(input);
  });
});
