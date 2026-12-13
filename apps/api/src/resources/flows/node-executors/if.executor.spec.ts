import { Logger } from '@nestjs/common';
import { FlowNodeRecord, ResourceFlowNodeType } from '@attraccess/application-models';
import { IfExecutor } from './if.executor';
import { FlowExecutionError } from '../errors/flow-execution.error';

function makeNode(data: Record<string, unknown>): FlowNodeRecord {
  return {
    id: 'n1',
    type: ResourceFlowNodeType.PROCESSING_IF,
    resourceId: 1,
    data,
  } as unknown as FlowNodeRecord;
}

describe('IfExecutor', () => {
  let executor: IfExecutor;

  beforeEach(() => {
    jest.spyOn(Logger.prototype, 'debug').mockImplementation(() => undefined);
    jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    executor = new IfExecutor();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('= operator', () => {
    it('returns output-true when string values are equal', async () => {
      const node = makeNode({
        path: 'a',
        comparisonOperator: '=',
        comparisonValue: 'hello',
        comparisonValueIsPath: false,
      });
      const input = { a: 'hello' };
      const result = await executor.execute(node, input);
      expect(result).toEqual({ payload: input, outputHandle: 'output-true' });
    });

    it('returns output-false when values differ', async () => {
      const node = makeNode({
        path: 'a',
        comparisonOperator: '=',
        comparisonValue: 'hello',
        comparisonValueIsPath: false,
      });
      const result = await executor.execute(node, { a: 'world' });
      expect(result.outputHandle).toBe('output-false');
    });
  });

  describe('fields with dots in their names', () => {
    const input = { 'ENERGY.Power': 5, device: { data: { 'ENERGY.Power': 7, '1-0:1.8.0': 1234 } } };
    it.each([
      ['ENERGY.Power', '5'],
      ['device.data.ENERGY.Power', '7'],
      ['device.data.1-0:1.8.0', '1234'],
    ])('finds %s', async (path, comparisonValue) => {
      const node = makeNode({ path, comparisonOperator: '=', comparisonValue, comparisonValueIsPath: false });
      expect((await executor.execute(node, input)).outputHandle).toBe('output-true');
    });

    it('finds the value to compare with, too', async () => {
      const node = makeNode({
        path: 'ENERGY.Power',
        comparisonOperator: '<',
        comparisonValue: 'device.data.ENERGY.Power',
        comparisonValueIsPath: true,
      });
      expect((await executor.execute(node, input)).outputHandle).toBe('output-true');
    });
  });

  describe('!= operator', () => {
    it('returns output-true when values differ', async () => {
      const node = makeNode({
        path: 'a',
        comparisonOperator: '!=',
        comparisonValue: 'hello',
        comparisonValueIsPath: false,
      });
      const result = await executor.execute(node, { a: 'world' });
      expect(result.outputHandle).toBe('output-true');
    });

    it('returns output-false when values are equal', async () => {
      const node = makeNode({
        path: 'a',
        comparisonOperator: '!=',
        comparisonValue: 'hello',
        comparisonValueIsPath: false,
      });
      const result = await executor.execute(node, { a: 'hello' });
      expect(result.outputHandle).toBe('output-false');
    });
  });

  // Relational operators read as `path <operator> comparisonValue` (ATT-790).
  describe('> operator', () => {
    it('returns output-true when sourceValue > comparisonValue', async () => {
      const node = makeNode({
        path: 'a',
        comparisonOperator: '>',
        comparisonValue: '50',
        comparisonValueIsPath: false,
      });
      const result = await executor.execute(node, { a: 80 });
      expect(result.outputHandle).toBe('output-true');
    });

    it('returns output-false when sourceValue < comparisonValue', async () => {
      const node = makeNode({
        path: 'a',
        comparisonOperator: '>',
        comparisonValue: '50',
        comparisonValueIsPath: false,
      });
      const result = await executor.execute(node, { a: 20 });
      expect(result.outputHandle).toBe('output-false');
    });

    it('returns output-false when the values are equal', async () => {
      const node = makeNode({
        path: 'a',
        comparisonOperator: '>',
        comparisonValue: '50',
        comparisonValueIsPath: false,
      });
      const result = await executor.execute(node, { a: 50 });
      expect(result.outputHandle).toBe('output-false');
    });
  });

  describe('< operator', () => {
    it('returns output-true when sourceValue < comparisonValue', async () => {
      const node = makeNode({
        path: 'a',
        comparisonOperator: '<',
        comparisonValue: '50',
        comparisonValueIsPath: false,
      });
      const result = await executor.execute(node, { a: 20 });
      expect(result.outputHandle).toBe('output-true');
    });

    it('returns output-false when sourceValue > comparisonValue', async () => {
      const node = makeNode({
        path: 'a',
        comparisonOperator: '<',
        comparisonValue: '50',
        comparisonValueIsPath: false,
      });
      const result = await executor.execute(node, { a: 80 });
      expect(result.outputHandle).toBe('output-false');
    });

    it('returns output-false when the values are equal', async () => {
      const node = makeNode({
        path: 'a',
        comparisonOperator: '<',
        comparisonValue: '50',
        comparisonValueIsPath: false,
      });
      const result = await executor.execute(node, { a: 50 });
      expect(result.outputHandle).toBe('output-false');
    });
  });

  describe('>= operator', () => {
    it('returns output-true when sourceValue > comparisonValue', async () => {
      const node = makeNode({
        path: 'a',
        comparisonOperator: '>=',
        comparisonValue: '50',
        comparisonValueIsPath: false,
      });
      const result = await executor.execute(node, { a: 80 });
      expect(result.outputHandle).toBe('output-true');
    });

    it('returns output-true when the values are equal', async () => {
      const node = makeNode({
        path: 'a',
        comparisonOperator: '>=',
        comparisonValue: '50',
        comparisonValueIsPath: false,
      });
      const result = await executor.execute(node, { a: 50 });
      expect(result.outputHandle).toBe('output-true');
    });

    it('returns output-false when sourceValue < comparisonValue', async () => {
      const node = makeNode({
        path: 'a',
        comparisonOperator: '>=',
        comparisonValue: '50',
        comparisonValueIsPath: false,
      });
      const result = await executor.execute(node, { a: 20 });
      expect(result.outputHandle).toBe('output-false');
    });
  });

  describe('<= operator', () => {
    it('returns output-true when sourceValue < comparisonValue', async () => {
      const node = makeNode({
        path: 'a',
        comparisonOperator: '<=',
        comparisonValue: '50',
        comparisonValueIsPath: false,
      });
      const result = await executor.execute(node, { a: 20 });
      expect(result.outputHandle).toBe('output-true');
    });

    it('returns output-true when the values are equal', async () => {
      const node = makeNode({
        path: 'a',
        comparisonOperator: '<=',
        comparisonValue: '50',
        comparisonValueIsPath: false,
      });
      const result = await executor.execute(node, { a: 50 });
      expect(result.outputHandle).toBe('output-true');
    });

    it('returns output-false when sourceValue > comparisonValue', async () => {
      const node = makeNode({
        path: 'a',
        comparisonOperator: '<=',
        comparisonValue: '50',
        comparisonValueIsPath: false,
      });
      const result = await executor.execute(node, { a: 80 });
      expect(result.outputHandle).toBe('output-false');
    });
  });

  describe('comparisonValueIsPath', () => {
    it('resolves comparisonValue from input via path when true', async () => {
      const node = makeNode({ path: 'a', comparisonOperator: '=', comparisonValue: 'b', comparisonValueIsPath: true });
      const result = await executor.execute(node, { a: 'x', b: 'x' });
      expect(result.outputHandle).toBe('output-true');
    });

    it('returns output-false when resolved comparison path differs from source', async () => {
      const node = makeNode({ path: 'a', comparisonOperator: '=', comparisonValue: 'b', comparisonValueIsPath: true });
      const result = await executor.execute(node, { a: 'x', b: 'y' });
      expect(result.outputHandle).toBe('output-false');
    });

    it('keeps path on the left for relational operators', async () => {
      const node = makeNode({ path: 'a', comparisonOperator: '>', comparisonValue: 'b', comparisonValueIsPath: true });
      await expect(executor.execute(node, { a: 80, b: 50 })).resolves.toMatchObject({
        outputHandle: 'output-true',
      });
      await expect(executor.execute(node, { a: 20, b: 50 })).resolves.toMatchObject({
        outputHandle: 'output-false',
      });
    });
  });

  describe('missing path defaults to ""', () => {
    it('treats a missing source path as empty string', async () => {
      const node = makeNode({
        path: 'missing',
        comparisonOperator: '=',
        comparisonValue: '',
        comparisonValueIsPath: false,
      });
      const result = await executor.execute(node, { a: 'x' });
      expect(result.outputHandle).toBe('output-true');
    });

    it('treats a missing comparison path as empty string when comparisonValueIsPath', async () => {
      const node = makeNode({
        path: 'a',
        comparisonOperator: '=',
        comparisonValue: 'missing',
        comparisonValueIsPath: true,
      });
      const result = await executor.execute(node, { a: '' });
      expect(result.outputHandle).toBe('output-true');
    });
  });

  describe('unknown operator', () => {
    it('throws FlowExecutionError on the default branch', async () => {
      const node = makeNode({
        path: 'a',
        comparisonOperator: '??',
        comparisonValue: '1',
        comparisonValueIsPath: false,
      });
      await expect(executor.execute(node, { a: 1 })).rejects.toBeInstanceOf(FlowExecutionError);
      await expect(executor.execute(node, { a: 1 })).rejects.toThrow(
        'FLOW_EXECUTION_ERROR: Unknown comparison operator: ??',
      );
    });
  });
});
