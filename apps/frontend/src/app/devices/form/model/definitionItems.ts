import type { DraftAction, DraftArgument, DraftDevice, DraftState } from './draft';
import { choiceValueOf, setsDefinitionOf } from './setStates';
import { type RequestRewriter, withPlacedKeys } from './withArgument';

// The parts of a definition that both kinds of device have, as they are sent to the API. It may be incomplete; the
// API says what is missing.

export type Json = Record<string, unknown>;

export const orNull = (text: string): string | null => (text.trim() === '' ? null : text.trim());

/** Only what its type uses, so what was entered for another type does not come back later. */
function stateDefinitionOf<Source>(
  { key, name, source, path, type, cumulative, ...state }: DraftState<Source>,
  sourceOf: (source: Source) => Json,
): Json {
  const isNumber = type === 'number';
  const isSwitch = type === 'boolean';
  return {
    key,
    name: name.trim(),
    source: sourceOf(source),
    path: orNull(path),
    type,
    unit: isNumber ? orNull(state.unit) : null,
    factor: isNumber ? state.factor : null,
    cumulative: isNumber && cumulative,
    onValue: isSwitch ? orNull(state.onValue) : null,
    offValue: isSwitch ? orNull(state.offValue) : null,
    options:
      type === 'enum'
        ? state.options.map((option) => ({
            value: choiceValueOf(option),
            name: option.name.trim() || option.match.trim(),
            match: option.match,
          }))
        : [],
  };
}

function argumentDefinitionOf(argument: DraftArgument): Json {
  const { type, required, min, max, numberDefault, textDefault } = argument;
  const base = { key: argument.key, name: argument.name.trim(), required, type };
  switch (type) {
    case 'text':
      return { ...base, multiline: argument.multiline, default: textDefault === '' ? null : textDefault };
    case 'number':
      return { ...base, min, max, step: argument.step, unit: orNull(argument.unit), default: numberDefault };
    case 'duration':
      return { ...base, min, max, default: numberDefault };
    case 'boolean':
      return { ...base, default: argument.booleanDefault };
    case 'choice':
      return {
        ...base,
        options: argument.options.map(({ value, name }) => ({ value, name: name.trim() || value.trim() })),
        default: textDefault === '' ? null : textDefault,
      };
    case 'color':
      return { ...base, default: orNull(textDefault) };
  }
}

const actionDefinitionOf = <Request>(
  action: DraftAction<Request>,
  states: readonly DraftState<unknown>[],
  requestOf: (request: Request) => Json,
): Json => ({
  key: action.key,
  name: action.name.trim(),
  arguments: action.arguments.map(argumentDefinitionOf),
  sets: setsDefinitionOf(action, states),
  request: requestOf(action.request),
  waitForAnswer: action.waitForAnswer,
  timeoutSeconds: action.timeoutSeconds,
});

/** What every device sends: its states and actions, each kind with its own sources and requests. */
export const commonDefinitionOf = <Source, Request>(
  { states, actions }: DraftDevice<Source, Request>,
  sourceOf: (source: Source) => Json,
  requestOf: (request: Request) => Json,
  rewritten: RequestRewriter<Request>,
): Json => ({
  states: states.map((state) => stateDefinitionOf(state, sourceOf)),
  // A name or key may still be in its field, so the request may use the earlier one.
  actions: actions.map((action) => actionDefinitionOf(withPlacedKeys(action, rewritten), states, requestOf)),
});
