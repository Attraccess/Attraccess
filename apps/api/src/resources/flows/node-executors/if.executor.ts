import { FlowNodeRecord, IfNodeDataSchema } from '@attraccess/application-models';
import { get } from 'lodash-es';
import z from 'zod';
import { FlowExecutionError } from '../errors/flow-execution.error';
import { NodeExecutor, NodeProcessingResult } from './node-executor.interface';
import { payloadPath } from './payload-path';

const valueAt = (input: object, path: unknown): unknown => get(input, payloadPath(input, String(path)), '');

export class IfExecutor implements NodeExecutor {
  async execute(node: FlowNodeRecord, input: object): Promise<NodeProcessingResult> {
    const {
      path,
      comparisonOperator,
      comparisonValue: comparisonValueTemplate,
      comparisonValueIsPath,
    } = node.data as z.infer<typeof IfNodeDataSchema>;

    const sourceValue = valueAt(input, path);
    let comparisonValue = comparisonValueTemplate;

    if (comparisonValueIsPath) {
      comparisonValue = valueAt(input, comparisonValue) as string;
    }

    let result: boolean;
    switch (comparisonOperator) {
      case '=':
        result = String(comparisonValue) === String(sourceValue);
        break;
      case '!=':
        result = String(comparisonValue) !== String(sourceValue);
        break;
      // Operand order matches how the node reads in the editor: path <operator> comparisonValue
      case '>':
        result = Number(sourceValue) > Number(comparisonValue);
        break;
      case '<':
        result = Number(sourceValue) < Number(comparisonValue);
        break;
      case '>=':
        result = Number(sourceValue) >= Number(comparisonValue);
        break;
      case '<=':
        result = Number(sourceValue) <= Number(comparisonValue);
        break;
      default: {
        const exhaustiveCheck: never = comparisonOperator;
        throw new FlowExecutionError(`Unknown comparison operator: ${exhaustiveCheck}`);
      }
    }

    return {
      payload: input,
      outputHandle: result ? 'output-true' : 'output-false',
    };
  }
}
