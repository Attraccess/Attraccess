import type { CustomDeviceArgument, CustomDeviceStateValue } from '@attraccess/application-models';

// What the drafts of HTTP and MQTT devices share: the device as it stands in the form, plus what only the form needs to
// know. Numbers may be missing while somebody types, and what does not fit the chosen type is kept, so switching back
// loses nothing. Each kind has its own draft (httpDraft.ts, mqttDraft.ts) with its own sources and requests.

export interface DraftItem {
  /** Names the item in the form only; keys can change and repeat while somebody types. */
  uid: string;
}

export interface DraftKeyed extends DraftItem {
  key: string;
  name: string;
  /** Flows may refer to the key, so it stays as it is. */
  isSaved: boolean;
  /** It was chosen, so it no longer follows the name. */
  hasOwnKey: boolean;
}

export interface DraftHeader extends DraftItem {
  name: string;
  /** Null: a secret the server keeps. */
  value: string | null;
  secret: boolean;
  isStored: boolean;
}

export interface DraftChoice extends DraftItem {
  value: string;
  name: string;
}

export interface DraftStateOption extends DraftChoice {
  /** The text the device sends. */
  match: string;
  isSaved: boolean;
}

/** A state, read from where `Source` says: a request of an HTTP device or a topic of an MQTT device. */
export interface DraftState<Source> extends DraftKeyed {
  source: Source;
  path: string;
  type: CustomDeviceStateValue['type'];
  unit: string;
  factor: number | null;
  onValue: string;
  offValue: string;
  options: DraftStateOption[];
  cumulative: boolean;
}

export interface DraftArgument extends DraftKeyed {
  /** The key the placeholders of the request use, once somebody changed the key; see withArgument.ts. */
  placedKey?: string;
  type: CustomDeviceArgument['type'];
  required: boolean;
  multiline: boolean;
  min: number | null;
  max: number | null;
  step: number | null;
  unit: string;
  options: DraftChoice[];
  /** The preset of texts, choices and colours. */
  textDefault: string;
  /** The preset of numbers and durations. */
  numberDefault: number | null;
  booleanDefault: boolean | null;
}

/** A lasting state an action sets. It points at items of the draft by their `uid`; see setStates.ts. */
export interface DraftSetState extends DraftItem {
  /** Null for a state the device does not report; `ownKey` then names it. */
  stateUid: string | null;
  ownKey: string;
  /** The input whose value it becomes. Without one it is `choiceUid`, a choice of the state, or the fixed `value`. */
  inputUid: string | null;
  choiceUid: string | null;
  value: boolean | number | string | null;
}

/** An action, which sends what `Request` says: an HTTP request or an MQTT message. */
export interface DraftAction<Request> extends DraftKeyed {
  arguments: DraftArgument[];
  sets: DraftSetState[];
  request: Request;
  waitForAnswer: boolean;
  timeoutSeconds: number | null;
}

/** What every device of the form has. */
export interface DraftDevice<Source, Request> {
  name: string;
  states: DraftState<Source>[];
  actions: DraftAction<Request>[];
}

/** The fields of the General card. */
export type DraftGeneral = Pick<DraftDevice<unknown, unknown>, 'name'>;

/** Changes a draft of one kind; its sections get it with the draft. */
export type DraftChange<Draft> = (change: (draft: Draft) => Draft) => void;

let lastUid = 0;
export const newUid = (): string => `item-${++lastUid}`;
