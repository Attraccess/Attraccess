import type { CustomDeviceSetState } from '@attraccess/application-models';
import { newUid, type DraftAction, type DraftSetState, type DraftState, type DraftStateOption } from './draft';

// What an action sets, between the form and the definition. The form points at states, inputs and choices by their
// `uid`, so a key that still follows its name, or a text that is still typed, stays connected.

type States = readonly DraftState<unknown>[];

/** The value a choice is stored under; it only follows its text until it is saved. */
export const choiceValueOf = ({ isSaved, value, match }: DraftStateOption): string => (isSaved ? value : match);

export function draftSetsOf(
  sets: readonly CustomDeviceSetState[],
  states: States,
  inputs: DraftAction<unknown>['arguments'],
): DraftSetState[] {
  return sets.map(({ state: key, value, argument }) => {
    const state = states.find((one) => one.key === key);
    const choice = state?.type === 'enum' ? state.options.find((option) => option.value === value) : undefined;
    return {
      uid: newUid(),
      stateUid: state?.uid ?? null,
      ownKey: state ? '' : key,
      inputUid: inputs.find((input) => input.key === argument)?.uid ?? null,
      choiceUid: choice?.uid ?? null,
      value: choice ? null : value,
    };
  });
}

/** What was removed meanwhile is empty, and the API says that it is missing. */
export function setsDefinitionOf({ sets, arguments: inputs }: DraftAction<unknown>, states: States) {
  return sets.map(({ stateUid, ownKey, inputUid, choiceUid, value }) => {
    const state = states.find(({ uid }) => uid === stateUid);
    const choice = state?.options.find(({ uid }) => uid === choiceUid);
    const argument = inputs.find(({ uid }) => uid === inputUid)?.key ?? null;
    return {
      state: stateUid === null ? ownKey.trim() : (state?.key ?? ''),
      value: argument === null ? ((choice && choiceValueOf(choice)) ?? value) : null,
      argument,
    };
  });
}

/** For an action that sets nothing yet: the on/off state first, which most actions are about. */
export const newSetState = (states: States, taken: readonly DraftSetState[]): DraftSetState => {
  const free = states.filter(({ uid }) => taken.every(({ stateUid }) => stateUid !== uid));
  return {
    uid: newUid(),
    stateUid: (free.find(({ type }) => type === 'boolean') ?? free[0])?.uid ?? null,
    ownKey: '',
    inputUid: null,
    choiceUid: null,
    value: null,
  };
};

/** The API takes a device with the actions `on` and `off` for a switch, without anything said about them. */
export const isKnownSwitch = (action: DraftAction<unknown>, siblings: readonly DraftAction<unknown>[]): boolean =>
  (action.key === 'on' || action.key === 'off') &&
  ['on', 'off'].every((key) => siblings.some((sibling) => sibling.key === key));
