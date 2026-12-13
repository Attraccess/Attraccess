import type { DraftArgument } from '../model/draft';

export type TrialValue = string | number | boolean | null;

/** What an input starts with when an action is tried: its preset. */
function presetOf({ type, textDefault, numberDefault, booleanDefault }: DraftArgument): TrialValue {
  if (type === 'number' || type === 'duration') return numberDefault;
  if (type === 'boolean') return booleanDefault;
  return textDefault;
}

/** Undefined: nothing was entered yet. An emptied input is null and stays empty. */
export const valueOf = (input: DraftArgument, entered: TrialValue | undefined): TrialValue =>
  entered === undefined ? presetOf(input) : entered;

/** What is sent by input key. An empty input is left out, so the API says whether it was needed. */
export function argumentsOf(
  inputs: readonly DraftArgument[],
  entered: Readonly<Record<string, TrialValue>>,
): Record<string, unknown> {
  return Object.fromEntries(
    inputs
      .map((input): [string, TrialValue] => [input.key, valueOf(input, entered[input.uid])])
      .filter(([, value]) => value !== null && value !== ''),
  );
}
