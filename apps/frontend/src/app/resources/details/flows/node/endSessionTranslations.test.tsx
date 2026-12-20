import { renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import de from './de.json';
import en from './en.json';

describe.each([
  ['en', en],
  ['de', de],
])('end-session node translations (%s)', (_locale, translations) => {
  it('explains the user id in plain words, without an expression', () => {
    // The field offers "Insert value" for expressions, so the help text only says what the field is for.
    const { result } = renderHook(() => useTranslations({ en: translations, de: translations }));
    const end = translations.nodes.output.resource.usage['end-session'].config;
    const helpText = result.current.t('nodes.output.resource.usage.end-session.config.userId.helpText');
    expect(end.userId.helpText).toContain(end.target.enum.user);
    expect(helpText).not.toContain('{{');
    expect(helpText).not.toContain('\\');
  });

  it('names the dropdown options exactly in the target help text', () => {
    const target = translations.nodes.output.resource.usage['end-session'].config.target;
    for (const label of Object.values(target.enum)) {
      expect(target.helpText).toContain(label);
    }
  });
});
