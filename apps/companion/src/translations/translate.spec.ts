import { languageOf, translate } from './translate';

it.each([
  ['de', 'de'],
  ['de-DE', 'de'],
  ['DE-ch', 'de'],
  ['en-GB', 'en'],
  ['fr', 'en'],
  ['den', 'en'],
  ['', 'en'],
])('uses for the locale %s the language %s', (locale, language) => {
  expect(languageOf(locale)).toBe(language);
});

it('fills in values', () => {
  expect(translate('de', 'done.deviceId', { id: 7 })).toBe('Geräte-ID: 7');
  expect(translate('en', 'about.message', { version: '1.2.3' })).toBe('Attraccess Companion\nVersion 1.2.3');
});
