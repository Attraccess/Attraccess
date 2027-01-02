import { afterEach, describe, expect, it } from 'vitest';
import { useTranslationState } from '@attraccess/plugins-frontend-ui';
import { syncDocumentLanguage } from './syncDocumentLanguage';

describe('syncDocumentLanguage', () => {
  afterEach(() => useTranslationState.setState({ language: 'en' }));

  it('puts the language in use on <html> and follows every change', () => {
    useTranslationState.setState({ language: 'de' });
    const stop = syncDocumentLanguage();
    expect(document.documentElement.lang).toBe('de');

    useTranslationState.setState({ language: 'en' });
    expect(document.documentElement.lang).toBe('en');
    stop();
  });
});
