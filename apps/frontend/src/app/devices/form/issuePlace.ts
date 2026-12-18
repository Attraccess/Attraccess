import type { CustomDeviceProviderKey } from '@attraccess/application-models';
import type { TFunction } from '@attraccess/plugins-frontend-ui';

const LISTS = ['states', 'events', 'actions'] as const;
type List = (typeof LISTS)[number];

interface NamedItem {
  name: string;
  source?: { connectionId: string | null };
  request?: { connectionId: string | null };
}
/** What names a place: the form as it stands, or a definition that is not accepted. */
export type NamedItems = Readonly<Record<List, readonly NamedItem[]>>;

/** The labels of the fields, by their place inside a connection, state, event or action. */
const FIELDS: Readonly<Record<string, string>> = {
  name: 'device.name',
  key: 'key.label',
  connectionId: 'http.connection',
  'source.connectionId': 'http.connection',
  'request.connectionId': 'http.connection',
  serverId: 'connections.server',
  baseUrl: 'connections.baseUrl',
  'login.username': 'connections.username',
  'login.password': 'connections.password',
  'login.token': 'connections.token',
  topic: 'states.topic',
  'source.topic': 'states.topic',
  'request.topic': 'states.topic',
  'source.path': 'http.path',
  'request.path': 'http.path',
  'request.method': 'http.method',
  'request.body': 'http.body',
  'request.payload': 'actions.payload',
  'request.reply.topic': 'actions.replyTopic',
  'request.reply.timeoutSeconds': 'actions.replySeconds',
  timeoutSeconds: 'actions.timeoutSeconds',
  path: 'states.valuePath',
  'match.path': 'states.valuePath',
  'match.value': 'events.matchValue',
  unit: 'states.unit',
  factor: 'states.factor',
  'source.pollSeconds': 'states.pollSeconds',
  'source.staleAfterMinutes': 'states.staleAfterMinutes',
};
const AVAILABILITY_FIELDS: Readonly<Record<string, string>> = {
  topic: 'availability.topic',
  path: 'states.valuePath',
  online: 'availability.online',
  offline: 'availability.offline',
  connectionId: 'http.connection',
};

/** Null for a place that has no label of its own. */
function fieldLabel(field: readonly string[], labels: Readonly<Record<string, string>>): string | null {
  if (field.includes('headers')) return 'http.headers';
  if (field[0] === 'arguments') return 'actions.inputs';
  if (field[0] === 'options') return 'choices.title';
  const key = field.join('.');
  return Object.hasOwn(labels, key) ? labels[key] : null;
}

/** In which part of the form an issue is and which field it is about, for people who cannot see the field. */
export function issuePlace(path: string, items: NamedItems, t: TFunction, kind: CustomDeviceProviderKey): string {
  const [section, index, ...field] = path.split('.');
  const withField = (place: string, label: string | null) => (label === null ? place : `${place}, ${t(label)}`);
  if (section === 'name') return t('device.name');
  if (section === 'availability') {
    return withField(t('availability.title'), fieldLabel(path.split('.').slice(1), AVAILABILITY_FIELDS));
  }
  if (section === 'connections') {
    const title = t(kind === 'mqtt' ? 'connections.titleMqtt' : 'connections.titleHttp');
    return withField(title, fieldLabel(field, FIELDS));
  }
  if (!LISTS.includes(section as List)) return t('device.title');

  const item = index === undefined ? undefined : items[section as List][Number(index)];
  if (!item) return t(`${section}.title`);
  const request = item.source ?? item.request;
  const label = fieldLabel(field, FIELDS);
  return withField(
    `${t(`${section}.title`)}, ${item.name || Number(index) + 1}`,
    label === 'http.path' && request?.connectionId === null ? 'http.fullAddress' : label,
  );
}
