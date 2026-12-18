import {
  HTTP_DEVICE_TEMPLATES,
  HttpDeviceDefinitionSchema,
  MQTT_DEVICE_TEMPLATES,
  MqttDeviceDefinitionSchema,
  type CustomDeviceTemplateInput,
} from '@attraccess/application-models';
import { describe, expect, it } from 'vitest';
import { httpDefinitionOf } from './httpDefinitionOf';
import { httpDraftOf } from './httpDraftOf';
import { emptyHttpDraft, newHttpRequest, newHttpSource, rewrittenHttpRequest } from './httpItems';
import { keyFromName } from './keys';
import { mqttDefinitionOf } from './mqttDefinitionOf';
import { mqttDraftOf } from './mqttDraftOf';
import { emptyMqttDraft, newMqttRequest, newMqttSource, rewrittenMqttRequest } from './mqttItems';
import { newAction, newArgument, newState, newStateOption } from './newItems';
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

/** An answer to every question of a template. */
const templateValues = (inputs: readonly CustomDeviceTemplateInput[]) =>
  Object.fromEntries(
    inputs.map(({ key, type, default: preset, options }) => [
      key,
      preset ?? (type === 'server' ? '1' : (options?.[0].value ?? (/url|address|host/i.test(key) ? 'http://h' : 'x'))),
    ]),
  );

describe('the form and the definition', () => {
  it('changes nothing of a saved HTTP device that nobody edited', () => {
    const draft = httpDraftOf({ name: 'Plug', definition: httpDefinition, isSaved: true });
    expect(HttpDeviceDefinitionSchema.parse(httpDefinitionOf(draft))).toEqual(httpDefinition);
  });

  it('changes nothing of a saved MQTT device that nobody edited', () => {
    const draft = mqttDraftOf({ name: 'Plug', definition: mqttDefinition, isSaved: true });
    expect(MqttDeviceDefinitionSchema.parse(mqttDefinitionOf(draft))).toEqual(mqttDefinition);
  });

  it('has its own model per kind: an HTTP device has no server, events or availability, an MQTT device no connections', () => {
    const httpDraft = httpDraftOf({ name: 'Plug', definition: httpDefinition, isSaved: true });
    expect(httpDraft).not.toHaveProperty('serverId');
    expect(httpDraft).not.toHaveProperty('events');
    const http = httpDefinitionOf(httpDraft);
    expect(http).toMatchObject({ connections: [{ id: 'http' }] });
    expect(http).not.toHaveProperty('serverId');
    expect(http).not.toHaveProperty('events');
    expect(http).not.toHaveProperty('availability');

    const mqttDraft = mqttDraftOf({ name: 'Plug', definition: mqttDefinition, isSaved: true });
    expect(mqttDraft).toMatchObject({ serverId: 3 });
    expect(mqttDraft).not.toHaveProperty('connections');
    // Nothing of an MQTT device points at a connection.
    expect(JSON.stringify(mqttDraft)).not.toContain('connectionId');
    const mqtt = mqttDefinitionOf(mqttDraft);
    expect(mqtt).toMatchObject({ serverId: 3, availability: { topic: 'plug/lwt' }, events: [{ key: 'press' }] });
    expect(mqtt).not.toHaveProperty('connections');
  });

  it('starts an empty HTTP device with one address, which new states and actions go to', () => {
    const draft = emptyHttpDraft();
    expect(draft.connections).toHaveLength(1);
    expect(newHttpSource(draft.connections).connectionId).toBe(draft.connections[0].id);
    expect(newHttpRequest(draft.connections).connectionId).toBe(draft.connections[0].id);
    // Without an address a request has a full address of its own.
    expect(newHttpRequest([]).connectionId).toBeNull();
  });

  it('starts an empty MQTT device on the server that was chosen', () => {
    const draft = emptyMqttDraft(3);
    expect(draft).toMatchObject({ serverId: 3, availability: null, events: [] });
    expect(newState(draft.states, newMqttSource()).source).toEqual({ topic: '', qos: null, staleAfterMinutes: null });
    expect(emptyMqttDraft(null).serverId).toBeNull();
  });

  it.each(HTTP_DEVICE_TEMPLATES)('keeps what the HTTP template $id fills in', (template) => {
    const built = template.build(templateValues(template.inputs), 'en');
    const draft = httpDraftOf({ name: '', definition: built, isSaved: false });
    expect(HttpDeviceDefinitionSchema.parse(httpDefinitionOf(draft))).toEqual(built);
  });

  it.each(MQTT_DEVICE_TEMPLATES)('keeps what the MQTT template $id fills in', (template) => {
    const built = template.build(templateValues(template.inputs), 'en');
    const draft = mqttDraftOf({ name: '', definition: built, isSaved: false });
    expect(MqttDeviceDefinitionSchema.parse(mqttDefinitionOf(draft))).toEqual(built);
  });

  it('knows which secrets are stored, and sends null to keep them', () => {
    const draft = httpDraftOf({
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
    expect(httpDefinitionOf(draft)).toMatchObject({
      connections: [{ login: { password: null }, headers: [{ value: null }] }],
    });
  });

  it('leaves out what does not belong to the chosen type', () => {
    const empty = emptyHttpDraft();
    const state = {
      ...newState([], newHttpSource(empty.connections)),
      name: 'Power',
      unit: 'W',
      factor: 2,
      onValue: 'yes',
      cumulative: true,
    };
    const only = (type: 'number' | 'boolean' | 'text') =>
      (httpDefinitionOf({ ...empty, states: [{ ...state, type }] }).states as Record<string, unknown>[])[0];
    expect(only('number')).toMatchObject({ unit: 'W', factor: 2, cumulative: true, onValue: null });
    expect(only('boolean')).toMatchObject({ unit: null, factor: null, cumulative: false, onValue: 'yes' });
    expect(only('text')).toMatchObject({ unit: null, onValue: null, options: [] });
  });

  it('takes the value of a new choice from the text of the device, but keeps a saved one', () => {
    const option = { ...newStateOption(), match: 'E', name: '' };
    const empty = emptyMqttDraft(3);
    const states = [
      {
        ...newState([], newMqttSource()),
        type: 'enum' as const,
        options: [option, { ...option, value: 'eco', isSaved: true, name: 'Eco' }],
      },
    ];
    expect(mqttDefinitionOf({ ...empty, states })).toMatchObject({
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
    const item = newState([], newMqttSource());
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
      ...newAction([], newHttpRequest([])),
      arguments: [input],
      request: {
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
    expect(withArgument(http, { ...input, key: 'level' }, rewrittenHttpRequest).request).toMatchObject({
      path: '/{{args.level}}/{{args.other}}',
      body: '{{args.level}}',
      headers: [{ value: '{{args.level}}' }, { value: null }],
    });

    const mqtt = {
      ...newAction([], newMqttRequest()),
      arguments: [input],
      request: {
        topic: 'a/{{args.value}}',
        payload: '{{args.value}}',
        qos: null,
        retain: null,
        reply: { topic: 'b/{{args.value}}', timeoutSeconds: 1 },
      },
    };
    expect(withArgument(mqtt, { ...input, key: 'level' }, rewrittenMqttRequest).request).toMatchObject({
      topic: 'a/{{args.level}}',
      payload: '{{args.level}}',
      reply: { topic: 'b/{{args.level}}' },
    });
    expect(withArgument(mqtt, { ...input, name: 'Level' }, rewrittenMqttRequest).request).toBe(mqtt.request);
  });
});
