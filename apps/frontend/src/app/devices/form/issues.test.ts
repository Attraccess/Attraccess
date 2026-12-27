import { describe, expect, it } from 'vitest';
import { issuePlace } from './issuePlace';
import { issuesOf, issueText } from './issues';
import { emptyHttpDraft, newHttpSource } from './model/httpItems';
import { emptyMqttDraft, newMqttSource } from './model/mqttItems';
import { newState } from './model/newItems';

describe('issuesOf', () => {
  it('reads what is wrong with a definition and ignores every other error', () => {
    const issues = [{ path: 'states.0.name', message: 'Enter a value.' }];
    expect(issuesOf({ body: { code: 'CUSTOM_DEVICE_INVALID', issues } })).toEqual(issues);
    expect(issuesOf({ body: { code: 'CUSTOM_DEVICE_INVALID' } })).toBeNull();
    expect(issuesOf({ body: { message: 'Forbidden' } })).toBeNull();
    expect(issuesOf(new Error('offline'))).toBeNull();
    expect(issuesOf(null)).toBeNull();
  });
});

describe('issueText', () => {
  it('says known messages in German and keeps unknown ones', () => {
    expect(issueText({ message: 'Enter a value.' }, 'de')).toBe('Geben Sie einen Wert ein.');
    expect(issueText({ message: 'Enter a value.' }, 'en')).toBe('Enter a value.');
    expect(issueText({ message: 'The action has no argument "level".' }, 'de')).toBe(
      'Die Aktion hat keine Eingabe „level“.',
    );
    expect(issueText({ message: 'Something new' }, 'de')).toBe('Something new');
    expect(issueText({ message: 'Choose a connection of this device' }, 'de')).toBe(
      'Wählen Sie eine Verbindung dieses Geräts',
    );
    expect(issueText({ message: 'Choose a state.' }, 'de')).toBe('Wählen Sie einen Zustand.');
    const known = { message: '"Level" is missing.', messageDe: '"Stufe" fehlt.' };
    expect(issueText(known, 'de')).toBe('"Stufe" fehlt.');
    expect(issueText(known, 'en')).toBe('"Level" is missing.');
  });

  it('puts messages of the schema in plain words', () => {
    expect(issueText({ message: 'Invalid input: expected string, received null' }, 'en')).toBe(
      'This is missing or not valid',
    );
    expect(issueText({ message: 'Too small: expected string to have >=1 characters' }, 'de')).toBe(
      'Das fehlt oder ist ungültig',
    );
  });
});

describe('issuePlace', () => {
  // The card of the MQTT server and its one field have the same name.
  const NAMES: Readonly<Record<string, string>> = {
    'connections.titleMqtt': 'MQTT server',
    'connections.server': 'MQTT server',
  };
  const t = (key: string) => NAMES[key] ?? key;
  const states = [{ ...newState([], newMqttSource()), name: 'Power' }, newState([], newMqttSource())];
  const mqtt = { ...emptyMqttDraft(3), states };

  it.each([
    ['name', 'device.name'],
    ['availability', 'availability.title'],
    ['availability.offline', 'availability.title, availability.offline'],
    // Where the API reports a server that does not exist: named once, not "MQTT server, MQTT server".
    ['serverId', 'MQTT server'],
    ['states.0.source.topic', 'states.title, Power, states.topic'],
    ['states.0.options.0.name', 'states.title, Power, choices.title'],
    ['states.0.cumulative', 'states.title, Power'],
    ['states.1.name', 'states.title, 2, device.name'],
    ['events.4.topic', 'events.title'],
  ])('names where %s of an MQTT device is', (path, place) => {
    expect(issuePlace(path, mqtt, t as never)).toBe(place);
  });

  it.each([
    ['connections', 'connections.titleHttp'],
    ['connections.0.baseUrl', 'connections.titleHttp, connections.baseUrl'],
    ['connections.0.headers.1.value', 'connections.titleHttp, http.headers'],
    ['states.0.source.connectionId', 'states.title, Power, http.connection'],
    ['actions.0.request.path', 'actions.title, 1, http.path'],
  ])('names where %s of an HTTP device is', (path, place) => {
    const http = emptyHttpDraft();
    const draft = {
      ...http,
      states: [{ ...newState([], newHttpSource(http.connections)), name: 'Power' }],
      actions: [{ uid: 'a', name: '', request: { connectionId: 'http' } }],
    };
    expect(issuePlace(path, draft, t as never)).toBe(place);
  });

  it('names the full address of a request without a connection', () => {
    const states = [{ ...newState([], newHttpSource([])), name: 'Power' }];
    expect(issuePlace('states.0.source.path', { states }, t as never)).toBe('states.title, Power, http.fullAddress');
  });
});
