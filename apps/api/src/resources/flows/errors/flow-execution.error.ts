import { UnprocessableEntityException } from '@nestjs/common';

export class FlowExecutionError extends UnprocessableEntityException {
  constructor(message: string) {
    super('FLOW_EXECUTION_ERROR: ' + message);
    this.name = 'FlowExecutionError';
  }
}

/** The refusal of the flow itself behind an error, also inside the failure of a step (a template that cannot be filled in). */
export function flowRefusalBehind(error: unknown): FlowExecutionError | null {
  for (let current = error; current instanceof Error; current = current.cause) {
    if (current instanceof FlowExecutionError) return current;
  }
  return null;
}
