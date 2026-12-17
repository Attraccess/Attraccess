import { describe, expect, it } from 'vitest';
import { issuePlace } from './issuePlace';
import { issuesOf, issueText } from './issues';
import { emptyDraftOf, newState } from './model/newItems';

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
    expect(issueText({ message: 'Enter a value.' }, 'de')).toBe('Gib einen Wert ein.');
    expect(issueText({ message: 'Enter a value.' }, 'en')).toBe('Enter a value.');
    expect(issueText({ message: 'The action has no argument "level".' }, 'de')).toBe(
      'Die Aktion hat keine Eingabe „level“.',
    );
    expect(issueText({ message: 'Something new' }, 'de')).toBe('Something new');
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
  const t = (key: string) => key;
  const empty = emptyDraftOf('mqtt');
  const draft = { ...empty, states: [{ ...newState(empty, 'mqtt'), name: 'Power' }, newState(empty, 'mqtt')] };
  it.each([
    ['name', 'device.name'],
    ['availability', 'availability.title'],
    ['availability.offline', 'availability.title, availability.offline'],
    ['connections', 'connections.titleMqtt'],
    ['connections.0.serverId', 'connections.titleMqtt, connections.server'],
    ['connections.0.headers.1.value', 'connections.titleMqtt, http.headers'],
    ['states.0.source.topic', 'states.title, Power, states.topic'],
    ['states.0.options.0.name', 'states.title, Power, choices.title'],
    ['states.0.cumulative', 'states.title, Power'],
    ['states.1.name', 'states.title, 2, device.name'],
    ['events.4.topic', 'events.title'],
  ])('names where %s is', (path, place) => {
    expect(issuePlace(path, draft, t as never, 'mqtt')).toBe(place);
  });

  it('names the full address of a request without a connection', () => {
    const http = { ...emptyDraftOf('http'), connections: [] };
    const states = [{ ...newState(http, 'http'), name: 'Power' }];
    expect(issuePlace('states.0.source.path', { ...http, states }, t as never, 'http')).toBe(
      'states.title, Power, http.fullAddress',
    );
  });
});
