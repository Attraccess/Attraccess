import { useTranslationState } from '@attraccess/plugins-frontend-ui';
import { afterEach, describe, expect, it } from 'vitest';
import { settingsItems } from './settingsItems';

afterEach(() => useTranslationState.setState({ language: 'en' }));

/** The entries the settings directory's search shows for a query: its title, description or a search term holds it. */
const found = (query: string) =>
  settingsItems()
    .filter((item) =>
      [item.title, item.description, ...(item.searchTerms ?? [])].join(' ').toLowerCase().includes(query.toLowerCase()),
    )
    .map((item) => item.key);

describe('settingsItems search terms', () => {
  it.each([
    ['en', 'Require check-in'],
    ['de', 'Check-in verlangen'],
  ] as const)('finds the entry with the check-in switch (%s)', (language, label) => {
    useTranslationState.setState({ language });
    expect(found(label)).toEqual(['booking']);
  });

  it('still finds both check-in related entries for "check-in"', () => {
    expect(found('check-in')).toEqual(['booking', 'check-in']);
  });
});
