import type { CustomDeviceArgument, CustomDeviceStateValue } from '@attraccess/application-models';
import type { DraftAction, DraftArgument, DraftKeyed, DraftState } from './draft';
import { newUid } from './draft';
import { newArgument } from './newItems';

// The parts of a stored definition that both kinds of device have, as the form holds them.

/** What the stored actions of both kinds have besides their request. */
interface StoredAction {
  key: string;
  name: string;
  arguments: readonly CustomDeviceArgument[];
  waitForAnswer: boolean;
  timeoutSeconds: number | null;
}

/** The name and key of a stored item; flows may use the key once it is saved. */
export const keyedOf = (item: { key: string; name: string }, isSaved: boolean): DraftKeyed => ({
  uid: newUid(),
  key: item.key,
  name: item.name,
  isSaved,
  hasOwnKey: true,
});

/** A stored state, read from `source` as the form holds it. */
export const draftStateOf = <Source>(
  item: CustomDeviceStateValue,
  source: Source,
  isSaved: boolean,
): DraftState<Source> => ({
  ...item,
  ...keyedOf(item, isSaved),
  source,
  path: item.path ?? '',
  unit: item.unit ?? '',
  onValue: item.onValue ?? '',
  offValue: item.offValue ?? '',
  options: item.options.map(({ value = '', name: label, match }) => ({
    uid: newUid(),
    value,
    name: label,
    match,
    isSaved,
  })),
});

/** A stored action, sending `request` as the form holds it. */
export const draftActionOf = <Request>(
  { key, name, arguments: inputs, waitForAnswer, timeoutSeconds }: StoredAction,
  request: Request,
  isSaved: boolean,
): DraftAction<Request> => ({
  ...keyedOf({ key, name }, isSaved),
  arguments: inputs.map((argument) => ({ ...draftArgumentOf(argument), ...keyedOf(argument, isSaved) })),
  request,
  waitForAnswer,
  timeoutSeconds,
});

function draftArgumentOf(argument: CustomDeviceArgument): DraftArgument {
  const base = { ...newArgument([]), required: argument.required, type: argument.type };
  switch (argument.type) {
    case 'text':
      return { ...base, multiline: argument.multiline, textDefault: argument.default ?? '' };
    case 'number':
      return {
        ...base,
        min: argument.min,
        max: argument.max,
        step: argument.step,
        unit: argument.unit ?? '',
        numberDefault: argument.default,
      };
    case 'duration':
      return { ...base, min: argument.min, max: argument.max, numberDefault: argument.default };
    case 'boolean':
      return { ...base, booleanDefault: argument.default };
    case 'choice':
      return {
        ...base,
        options: argument.options.map((option) => ({ uid: newUid(), ...option })),
        textDefault: argument.default ?? '',
      };
    case 'color':
      return { ...base, textDefault: argument.default ?? '' };
  }
}
