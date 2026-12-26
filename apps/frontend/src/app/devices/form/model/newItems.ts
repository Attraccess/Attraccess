import { CUSTOM_DEVICE_DEFAULT_ACTION_SECONDS } from '@attraccess/application-models';
import type {
  DraftAction,
  DraftArgument,
  DraftChoice,
  DraftGeneral,
  DraftKeyed,
  DraftState,
  DraftStateOption,
} from './draft';
import { newUid } from './draft';
import { keyFromName } from './keys';
import { placedKeyOf } from './withArgument';

// New items of both kinds of device; httpItems.ts and mqttItems.ts add what only one kind has.

const emptyDrafts = new WeakSet<object>();

/** Marks a draft that nothing was entered for: nothing of it is a loss when it is left. */
export function markedEmpty<Draft extends object>(draft: Draft): Draft {
  emptyDrafts.add(draft);
  return draft;
}

/** Whether the draft was made as an empty one: nothing of it is a loss when it is left. */
export const isEmptyDraft = (draft: object): boolean => emptyDrafts.has(draft);

/** The General card of a new device. */
export const NEW_GENERAL: DraftGeneral = { name: '' };

/** The name and key of a new state, event, action or input. */
export const newKeyed = (taken: readonly DraftKeyed[], fallback: string): DraftKeyed => ({
  uid: newUid(),
  key: keyFromName(
    '',
    taken.map(({ key }) => key),
    fallback,
  ),
  name: '',
  isSaved: false,
  hasOwnKey: false,
});

/** A state read from `source`, the new source of the kind of device. */
export const newState = <Source>(states: readonly DraftState<Source>[], source: Source): DraftState<Source> => ({
  ...newKeyed(states, 'state'),
  source,
  path: '',
  type: 'boolean',
  unit: '',
  factor: null,
  onValue: '',
  offValue: '',
  options: [],
  cumulative: false,
});

export const newChoice = (): DraftChoice => ({ uid: newUid(), value: '', name: '' });

export const newStateOption = (): DraftStateOption => ({
  uid: newUid(),
  value: '',
  name: '',
  match: '',
  isSaved: false,
});

/** An action that sends `request`, the new request of the kind of device. */
export const newAction = <Request>(
  actions: readonly DraftAction<Request>[],
  request: Request,
): DraftAction<Request> => ({
  ...newKeyed(actions, 'action'),
  arguments: [],
  sets: [],
  request,
  waitForAnswer: true,
  timeoutSeconds: CUSTOM_DEVICE_DEFAULT_ACTION_SECONDS,
});

export const newArgument = (taken: readonly DraftArgument[]): DraftArgument => ({
  // Keys the request still uses for another input are taken too.
  ...newKeyed(
    taken.flatMap((input) => [input, { ...input, key: placedKeyOf(input) }]),
    'value',
  ),
  type: 'text',
  required: true,
  multiline: false,
  min: null,
  max: null,
  step: null,
  unit: '',
  options: [],
  textDefault: '',
  numberDefault: null,
  booleanDefault: null,
});
