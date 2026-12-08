import { describe, expect, it } from 'vitest';
import API_ERROR_TRANSLATIONS_EN from '../../global-translations/api-errors.en.json';
import API_ERROR_TRANSLATIONS_DE from '../../global-translations/api-errors.de.json';
import { toApiErrorNotice } from './apiErrorNotice';

const lookup = (translations: Record<string, unknown>) => (key: string) =>
  key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown>)?.[part], translations);

describe('toApiErrorNotice', () => {
  it.each([
    [API_ERROR_TRANSLATIONS_EN, 'Account disabled'],
    [API_ERROR_TRANSLATIONS_DE, 'Konto deaktiviert'],
  ])('translates the refused sign-in of a disabled account', (translations, title) => {
    const find = lookup({ api: translations });
    const error = Object.assign(new Error('UserDisabledException'), { body: { message: 'UserDisabledException' } });

    const notice = toApiErrorNotice(
      error,
      ((key: string) => find(key) as string) as never,
      ((key: string) => find(key) !== undefined) as never,
    );

    expect(notice.title).toBe(title);
  });
});
