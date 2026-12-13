import type { CustomDeviceArgument, CustomDeviceDefinition } from '@attraccess/application-models';

// The device as it stands in the form: the definition, plus what only the form needs to know. Numbers may be missing
// while somebody types, and what does not fit the chosen type is kept, so switching back loses nothing.

interface DraftItem {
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

export interface DraftLogin {
  type: 'none' | 'basic' | 'bearer';
  username: string;
  password: string | null;
  token: string | null;
  isPasswordStored: boolean;
  isTokenStored: boolean;
}

export interface DraftMqttConnection extends DraftItem {
  id: string;
  kind: 'mqtt';
  serverId: number | null;
}

export interface DraftHttpConnection extends DraftItem {
  id: string;
  kind: 'http';
  baseUrl: string;
  login: DraftLogin;
  headers: DraftHeader[];
}

export type DraftConnection = DraftMqttConnection | DraftHttpConnection;

export interface DraftHttpRequest {
  kind: 'http';
  connectionId: string | null;
  method: string;
  path: string;
  headers: DraftHeader[];
  body: string;
}

export interface DraftHttpSource extends DraftHttpRequest {
  pollSeconds: number | null;
}

export interface DraftMqttSource {
  kind: 'mqtt';
  connectionId: string;
  topic: string;
  qos: number | null;
  staleAfterMinutes: number | null;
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

export interface DraftState extends DraftKeyed {
  source: DraftHttpSource | DraftMqttSource;
  path: string;
  type: CustomDeviceDefinition['states'][number]['type'];
  unit: string;
  factor: number | null;
  onValue: string;
  offValue: string;
  options: DraftStateOption[];
  cumulative: boolean;
}

export interface DraftEvent extends DraftKeyed {
  connectionId: string;
  topic: string;
  qos: number | null;
  includeRetained: boolean;
  match: { path: string; value: string } | null;
}

export interface DraftArgument extends DraftKeyed {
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

export interface DraftMqttRequest {
  kind: 'mqtt';
  connectionId: string;
  topic: string;
  payload: string;
  qos: number | null;
  retain: boolean | null;
  reply: { topic: string; timeoutSeconds: number | null } | null;
}

export interface DraftAction extends DraftKeyed {
  arguments: DraftArgument[];
  request: DraftHttpRequest | DraftMqttRequest;
  waitForAnswer: boolean;
  timeoutSeconds: number | null;
}

export interface DraftAvailability {
  connectionId: string;
  topic: string;
  path: string;
  online: string;
  offline: string;
}

export interface DeviceDraft {
  name: string;
  type: CustomDeviceDefinition['type'];
  model: string;
  discoveryId: string | null;
  connections: DraftConnection[];
  availability: DraftAvailability | null;
  states: DraftState[];
  events: DraftEvent[];
  actions: DraftAction[];
}

let lastUid = 0;
export const newUid = (): string => `item-${++lastUid}`;
