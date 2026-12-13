// Reads the settings of the old nodes. One that could not work before is reported, not repaired.
import type { Problem } from './problems';
import type { Data } from './flows';
import { splitTemplate, type Parts } from './split-template';

export class InvalidSettingError extends Error {
  constructor(readonly problem: Problem) {
    super(problem.code);
    this.name = 'InvalidSettingError';
  }
}

export const invalid = (field: string | null, message: string, expression: string | null = null): InvalidSettingError =>
  new InvalidSettingError({ field, expression, code: 'invalid_setting', details: { message } });

const shown = (value: unknown): string | null => (value === undefined ? null : (JSON.stringify(value) ?? null));

const MAX_LENGTH: Readonly<Record<string, number>> = { body: 1_000_000, payload: 1_000_000 };
const DEFAULT_MAX_LENGTH = 9_000;

/** The text of a setting; a missing one is empty. */
export function textSetting(data: Data, field: string): string {
  const value = data[field] ?? '';
  if (typeof value !== 'string') throw invalid(field, 'This must be a text', shown(value));
  if (value.length > (MAX_LENGTH[field] ?? DEFAULT_MAX_LENGTH)) throw invalid(field, 'This text is too long');
  return value;
}

export const templateSetting = (data: Data, field: string): Parts => splitTemplate(textSetting(data, field));

/** A whole number of at least `min`; null when it is not set. */
export function numberSetting(data: Data, field: string, { min, max }: { min: number; max?: number }): number | null {
  const value = data[field] ?? null;
  if (value === null) return null;
  if (typeof value === 'number' && Number.isInteger(value) && value >= min && value <= (max ?? value)) return value;
  throw invalid(
    field,
    `This must be a whole number of at least ${min}${max ? ` and at most ${max}` : ''}`,
    shown(value),
  );
}

export function booleanSetting(data: Data, field: string): boolean | null {
  const value = data[field] ?? null;
  if (typeof value === 'boolean') return value;
  if (value === null) return null;
  throw invalid(field, 'This must be yes or no', shown(value));
}

const BEHAVIORS = ['fail-flow', 'failure-output', 'log-and-continue'] as const;
/**
 * What happens when the node fails. Nodes saved before the choice existed have none: their branch ended there and the
 * rest went on. A failure output that leads nowhere does exactly that; `log-and-continue` would go on to what follows,
 * such as an unlock after a wait that timed out.
 */
export const failureBehaviorOf = ({ failureBehavior }: Data): string =>
  BEHAVIORS.find((behavior) => behavior === failureBehavior) ?? 'failure-output';

/** Whether the node only hands its message or request over. */
export const isDispatch = ({ completionBehavior }: Data): boolean => completionBehavior === 'dispatch';
