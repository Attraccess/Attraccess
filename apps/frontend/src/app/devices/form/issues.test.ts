import { describe, expect, it } from 'vitest';
import { issuePlace } from './issuePlace';
import { issuesOf, issueText } from './issues';
import { EMPTY_DRAFT, newState } from './model/newItems';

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
    expect(issueText('Enter a value.', 'de')).toBe('Gib einen Wert ein.');
    expect(issueText('Enter a value.', 'en')).toBe('Enter a value.');
    expect(issueText('The action has no argument "level".', 'de')).toBe('Die Aktion hat keine Eingabe „level“.');
    expect(issueText('Something new', 'de')).toBe('Something new');
  });

  it('puts messages of the schema in plain words', () => {
    expect(issueText('Invalid input: expected string, received null', 'en')).toBe('This is missing or not valid');
    expect(issueText('Too small: expected string to have >=1 characters', 'de')).toBe('Das fehlt oder ist ungültig');
  });
});

describe('issuePlace', () => {
  const t = (key: string) => key;
  const draft = { ...EMPTY_DRAFT, states: [{ ...newState(EMPTY_DRAFT), name: 'Power' }, newState(EMPTY_DRAFT)] };
  it.each([
    ['name', 'device.name'],
    ['availability.topic', 'device.title'],
    ['connections', 'connections.title'],
    ['connections.1.baseUrl', 'connections.title 2'],
    ['states.0.source.topic', 'states.title, Power'],
    ['states.1.name', 'states.title, 2, device.name'],
    ['events.4.topic', 'events.title'],
  ])('names where %s is', (path, place) => {
    expect(issuePlace(path, draft, t as never)).toBe(place);
  });
});
