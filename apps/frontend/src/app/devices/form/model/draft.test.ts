import {
  HTTP_DEVICE_TEMPLATES,
  HttpDeviceDefinitionSchema,
  MQTT_DEVICE_TEMPLATES,
  MqttDeviceDefinitionSchema,
} from '@attraccess/application-models';
import { describe, expect, it } from 'vitest';
import { definitionOf } from './definitionOf';
import { draftOf } from './draftOf';
import { keyFromName } from './keys';
import { emptyDraftOf, newAction, newArgument, newState, newStateOption } from './newItems';
import { renamed } from './renamed';
import { withArgument } from './withArgument';

const mqttDefinition = MqttDeviceDefinitionSchema.parse({
  type: 'plug',
  model: 'Maker 1',
  discoveryId: 'found',
  serverId: 3,
  availability: { topic: 'plug/lwt', path: null, online: 'Online', offline: 'Offline' },
  states: [{ key: 'on', name: 'On', source: { topic: 'plug/on' }, type: 'boolean' }],
  events: [{ key: 'press', name: 'Press', topic: 'plug/#', match: { path: 'button', value: '1' } }],
  actions: [
    {
      key: 'set',
      name: 'Set',
      arguments: [
        { key: 'text', name: 'Text', type: 'text', default: 'a' },
        { key: 'level', name: 'Level', type: 'number', min: 0, max: 100, step: 5, unit: '%', default: 50 },
        { key: 'time', name: 'Time', type: 'duration', min: 1, default: 2 },
        { key: 'flag', name: 'Flag', type: 'boolean', default: false },
        { key: 'mode', name: 'Mode', type: 'choice', options: [{ value: 'a', name: 'A' }], default: 'a' },
        { key: 'tint', name: 'Tint', type: 'color', default: '#ff0000' },
      ],
      request: {
        topic: 'plug/set',
        payload: '{{args.level}}',
        reply: { topic: 'plug/done' },
      },
    },
  ],
});

const httpDefinition = HttpDeviceDefinitionSchema.parse({
  type: 'plug',
  model: 'Maker 2',
  connections: [
    {
      id: 'http',
      baseUrl: 'http://192.168.1.20',
      login: { type: 'basic', username: 'admin', password: null },
      headers: [{ name: 'X-Key', value: null, secret: true }],
    },
  ],
  states: [
    {
      key: 'mode',
      name: 'Mode',
      source: { connectionId: 'http', path: '/mode', headers: [{ name: 'A', value: 'b' }] },
      path: 'a.b',
      type: 'enum',
      options: [{ value: 'eco', name: 'Eco', match: 'E' }],
    },
  ],
  actions: [{ key: 'off', name: 'Off', request: { connectionId: null, path: 'http://x/off' } }],
});

describe('the form and the definition', () => {
  it.each([
    ['http', httpDefinition],
    ['mqtt', mqttDefinition],
  ] as const)('changes nothing of a saved %s device that nobody edited', (kind, definition) => {
    const draft = draftOf({ kind, name: 'Plug', definition, isSaved: true });
    const schema = kind === 'mqtt' ? MqttDeviceDefinitionSchema : HttpDeviceDefinitionSchema;
    expect(schema.parse(definitionOf(draft, kind))).toEqual(definition);
  });

  it('sends an HTTP device without the fields of an MQTT device, and the other way round', () => {
    const http = definitionOf(
      draftOf({ kind: 'http', name: 'Plug', definition: httpDefinition, isSaved: true }),
      'http',
    );
    expect(http).toMatchObject({ connections: [{ id: 'http' }] });
    expect(http).not.toHaveProperty('serverId');
    expect(http).not.toHaveProperty('events');
    const mqtt = definitionOf(
      draftOf({ kind: 'mqtt', name: 'Plug', definition: mqttDefinition, isSaved: true }),
      'mqtt',
    );
    expect(mqtt).toMatchObject({ serverId: 3, availability: { topic: 'plug/lwt' }, events: [{ key: 'press' }] });
    expect(mqtt).not.toHaveProperty('connections');
  });

  it.each(['http', 'mqtt'] as const)('starts an empty %s device with one connection of its kind', (kind) => {
    const draft = emptyDraftOf(kind, 3);
    expect(draft.connections).toHaveLength(1);
    expect(draft.connections[0].kind).toBe(kind);
    expect(newState(draft, kind).source.kind).toBe(kind);
    expect(newAction(draft, kind).request.kind).toBe(kind);
    expect(newState(draft, kind).source.connectionId).toBe(draft.connections[0].id);
  });

  it.each([
    ...HTTP_DEVICE_TEMPLATES.map((template) => ['http', template] as const),
    ...MQTT_DEVICE_TEMPLATES.map((template) => ['mqtt', template] as const),
  ])('keeps what the %s template %s fills in', (kind, template) => {
    const values = Object.fromEntries(
      template.inputs.map(({ key, type, default: preset, options }) => [
        key,
        preset ??
          (type === 'server' ? '1' : (options?.[0].value ?? (/url|address|host/i.test(key) ? 'http://h' : 'x'))),
      ]),
    );
    const built = template.build(values, 'en');
    const draft = draftOf({ kind, name: '', definition: built, isSaved: false });
    const schema = kind === 'mqtt' ? MqttDeviceDefinitionSchema : HttpDeviceDefinitionSchema;
    expect(schema.parse(definitionOf(draft, kind))).toEqual(built);
  });

  it('knows which secrets are stored, and sends null to keep them', () => {
    const draft = draftOf({
      kind: 'http',
      name: 'Plug',
      definition: httpDefinition,
      storedSecrets: ['connections.0.login.password', 'connections.0.headers.0.value'],
      isSaved: true,
    });
    const [http] = draft.connections;
    expect(http).toMatchObject({
      login: { isPasswordStored: true, password: null },
      headers: [{ isStored: true, value: null }],
    });
    expect(definitionOf(draft, 'http')).toMatchObject({
      connections: [{ login: { password: null }, headers: [{ value: null }] }],
    });
  });

  it('leaves out what does not belong to the chosen type', () => {
    const empty = emptyDraftOf('http');
    const state = { ...newState(empty, 'http'), name: 'Power', unit: 'W', factor: 2, onValue: 'yes', cumulative: true };
    const only = (type: 'number' | 'boolean' | 'text') =>
      (definitionOf({ ...empty, states: [{ ...state, type }] }, 'http').states as Record<string, unknown>[])[0];
    expect(only('number')).toMatchObject({ unit: 'W', factor: 2, cumulative: true, onValue: null });
    expect(only('boolean')).toMatchObject({ unit: null, factor: null, cumulative: false, onValue: 'yes' });
    expect(only('text')).toMatchObject({ unit: null, onValue: null, options: [] });
  });

  it('takes the value of a new choice from the text of the device, but keeps a saved one', () => {
    const option = { ...newStateOption(), match: 'E', name: '' };
    const empty = emptyDraftOf('mqtt');
    const states = [
      {
        ...newState(empty, 'mqtt'),
        type: 'enum' as const,
        options: [option, { ...option, value: 'eco', isSaved: true, name: 'Eco' }],
      },
    ];
    expect(definitionOf({ ...empty, states }, 'mqtt')).toMatchObject({
      states: [
        {
          options: [
            { value: 'E', name: 'E', match: 'E' },
            { value: 'eco', name: 'Eco', match: 'E' },
          ],
        },
      ],
    });
  });
});

describe('keys', () => {
  it.each([
    ['Tür offen', 'tuer_offen'],
    ['  Café No. 1 ', 'cafe_no_1'],
    ['1. Etage', 'etage'],
    ['温度', 'state'],
    ['Power', 'power_2'],
  ])('makes %s into %s', (name, key) => {
    expect(keyFromName(name, ['power'], 'state')).toBe(key);
  });

  it('follow the name until the item is saved or got a key of its own', () => {
    const item = newState(emptyDraftOf('http'), 'http');
    expect(renamed(item, 'Power', [item], 'state').key).toBe('power');
    expect(renamed({ ...item, isSaved: true }, 'Power', [item], 'state')).toMatchObject({
      key: 'state',
      name: 'Power',
    });
    expect(renamed({ ...item, hasOwnKey: true }, 'Power', [item], 'state').key).toBe('state');
  });

  it('are changed where an action uses them', () => {
    const input = { ...newArgument([]), key: 'value' };
    const http = {
      ...newAction(emptyDraftOf('http'), 'http'),
      arguments: [input],
      request: {
        kind: 'http' as const,
        connectionId: null,
        method: 'POST',
        path: '/{{args.value}}/{{args.other}}',
        body: '{{ args.value }}',
        headers: [
          { uid: 'a', name: 'A', value: '{{args.value}}', secret: false, isStored: false },
          { uid: 'b', name: 'B', value: null, secret: true, isStored: true },
        ],
      },
    };
    expect(withArgument(http, { ...input, key: 'level' }).request).toMatchObject({
      path: '/{{args.level}}/{{args.other}}',
      body: '{{args.level}}',
      headers: [{ value: '{{args.level}}' }, { value: null }],
    });

    const mqtt = {
      ...http,
      request: {
        kind: 'mqtt' as const,
        connectionId: 'mqtt',
        topic: 'a/{{args.value}}',
        payload: '{{args.value}}',
        qos: null,
        retain: null,
        reply: { topic: 'b/{{args.value}}', timeoutSeconds: 1 },
      },
    };
    expect(withArgument(mqtt, { ...input, key: 'level' }).request).toMatchObject({
      topic: 'a/{{args.level}}',
      payload: '{{args.level}}',
      reply: { topic: 'b/{{args.level}}' },
    });
    expect(withArgument(mqtt, { ...input, name: 'Level' }).request).toBe(mqtt.request);
  });
});
