import { afterEach, describe, expect, it, vi } from 'vitest';
import { useTranslationState } from '@attraccess/plugins-frontend-ui';
import { ApiError } from '@attraccess/react-query-client';
import { LicenseRefusalCode } from '@attraccess/application-models';
import {
  getApiErrorMessage,
  getLicenseRefusal,
  getTranslationKeyForApiError,
  isLicenseRefusal,
  isNetworkRestrictedError,
} from './apiError';
import API_ERROR_TRANSLATIONS_EN from '../global-translations/api-errors.en.json';
import API_ERROR_TRANSLATIONS_DE from '../global-translations/api-errors.de.json';

function getTranslation(translations: Record<string, unknown>, key: string) {
  return key.split('.').reduce<unknown>((value, part) => (value as Record<string, unknown>)?.[part], translations);
}

describe('getTranslationKeyForApiError', () => {
  it('returns the inactive email translation key when available', () => {
    const tExists = vi.fn().mockReturnValue(true);
    const error = {
      body: {
        message: 'UserEmailNotVerifiedException',
      },
    };

    const result = getTranslationKeyForApiError({
      error: error as unknown as Error,
      t: (key: string) => key,
      tExists,
      baseTranslationKey: 'api',
      fallbackKey: 'generic',
    });

    expect(result.key).toBe('api.UserEmailNotVerifiedException');
    expect(result.errorMessage).toBe('UserEmailNotVerifiedException');
  });

  it.each([
    ['English', API_ERROR_TRANSLATIONS_EN, 'Invalid CSV file'],
    ['German', API_ERROR_TRANSLATIONS_DE, 'Ungültige CSV-Datei'],
  ])('uses a localized INVALID_CSV error message in %s', (_locale, translations, expectedTitle) => {
    const result = getTranslationKeyForApiError({
      error: { body: { message: 'INVALID_CSV' } } as unknown as Error,
      t: (key: string) => key,
      tExists: (key: string) => getTranslation({ api: translations }, key) !== undefined,
      baseTranslationKey: 'api',
    });

    expect(result.key).toBe('api.INVALID_CSV');
    expect(getTranslation(translations, 'INVALID_CSV.title')).toBe(expectedTitle);
    expect(getTranslation(translations, 'INVALID_CSV.description')).not.toBe('INVALID_CSV');
  });

  it.each([
    ['English', API_ERROR_TRANSLATIONS_EN, 'Session already ended', /no longer running/],
    ['German', API_ERROR_TRANSLATIONS_DE, 'Sitzung bereits beendet', /läuft nicht mehr/],
  ])('says in %s that the session ended meanwhile', (_locale, translations, title, description) => {
    const { key } = getTranslationKeyForApiError({
      error: { status: 400, body: { message: 'No active session found' } } as unknown as Error,
      t: (text: string) => text,
      tExists: (text: string) => getTranslation({ api: translations }, text) !== undefined,
      baseTranslationKey: 'api',
    });
    expect(getTranslation({ api: translations }, `${key}.title`)).toBe(title);
    expect(getTranslation({ api: translations }, `${key}.description`)).toMatch(description);
  });

  describe.each([
    ['English', API_ERROR_TRANSLATIONS_EN],
    ['German', API_ERROR_TRANSLATIONS_DE],
  ] as const)('%s user error translations', (_locale, translations) => {
    it.each([
      'Email already exists',
      'Username already exists',
      'DUPLICATE_IN_DB',
      'NO_CANDIDATES_IN_CSV',
      'MISSING_HEADER_ROW',
    ] as const)('translates "%s"', (message) => {
      const result = getTranslationKeyForApiError({
        error: { body: { message } } as unknown as Error,
        t: (key: string) => key,
        tExists: (key: string) => getTranslation({ api: translations }, key) !== undefined,
        baseTranslationKey: 'api',
      });
      const entry = translations[message];

      expect(result.key).toBe(`api.${message}`);
      expect(entry.title).toBeTruthy();
      expect(entry.title).not.toBe(message);
      expect(entry.title).not.toBe(translations.generic.title);
      expect(entry.description).toBeTruthy();
      expect(entry.description).not.toContain('{{');
      expect(entry.description).not.toContain(message);
    });
  });

  it('keeps the English and German API error keys in parity', () => {
    expect(Object.keys(API_ERROR_TRANSLATIONS_DE).sort()).toEqual(Object.keys(API_ERROR_TRANSLATIONS_EN).sort());
  });

  it.each([
    ['English', API_ERROR_TRANSLATIONS_EN, 'Meter not set up', 'METER_NOT_CONFIGURED: Heartbeats'],
    ['German', API_ERROR_TRANSLATIONS_DE, 'Zähler nicht eingerichtet', 'METER_NOT_CONFIGURED: Heartbeats'],
    [
      'English',
      API_ERROR_TRANSLATIONS_EN,
      'Meter not set up',
      'METER_INITIALIZATION_FAILED: METER_NOT_CONFIGURED: Heartbeats',
    ],
    [
      'German',
      API_ERROR_TRANSLATIONS_DE,
      'Zähler nicht eingerichtet',
      'METER_INITIALIZATION_FAILED: METER_NOT_CONFIGURED: Heartbeats',
    ],
  ])('uses localized setup guidance in %s (case %#)', (_locale, translations, expectedTitle, message) => {
    const result = getTranslationKeyForApiError({
      error: { body: { message } } as unknown as Error,
      t: (key: string) => key,
      tExists: (key: string) => getTranslation({ api: translations }, key) !== undefined,
      baseTranslationKey: 'api',
    });

    expect(result.key).toBe('api.METER_NOT_CONFIGURED');
    expect(result.errorMessage).toBe('Heartbeats');
    expect(getTranslation(translations, 'METER_NOT_CONFIGURED.title')).toBe(expectedTitle);
  });

  it.each([
    ['METER_SETTLEMENT_FAILED: meter offline', 'api.METER_SETTLEMENT_FAILED', 'meter offline'],
    ['METER_INITIALIZATION_FAILED: meter offline', 'api.METER_INITIALIZATION_FAILED', 'meter offline'],
    [
      'METER_INITIALIZATION_FAILED: FLOW_EXECUTION_ERROR: device offline',
      'api.METER_INITIALIZATION_FAILED',
      'FLOW_EXECUTION_ERROR: device offline',
    ],
    [
      'METER_INITIALIZATION_FAILED: METER_NOT_CONFIGURED: Heartbeats: METER_INITIALIZATION_FAILED: counter',
      'api.METER_NOT_CONFIGURED',
      'Heartbeats: METER_INITIALIZATION_FAILED: counter',
    ],
  ])('preserves the reason for %s', (message, key, errorMessage) => {
    const result = getTranslationKeyForApiError({
      error: { body: { message } } as unknown as Error,
      t: (key: string) => key,
      tExists: () => true,
      baseTranslationKey: 'api',
    });

    expect(result.key).toBe(key);
    expect(result.errorMessage).toBe(errorMessage);
  });

  it.each([
    ['English', API_ERROR_TRANSLATIONS_EN, 'Website not approved'],
    ['German', API_ERROR_TRANSLATIONS_DE, 'Website nicht zugelassen'],
  ])('explains a refused cross-site write in %s', (_locale, translations, expectedTitle) => {
    const result = getTranslationKeyForApiError({
      error: { body: { message: 'This website is not approved to make changes' } } as unknown as Error,
      t: (key: string) => key,
      tExists: (key: string) => getTranslation({ api: translations }, key) !== undefined,
      baseTranslationKey: 'api',
      fallbackKey: 'generic',
    });

    expect(result.key).toBe('api.This website is not approved to make changes');
    expect(getTranslation(translations, 'This website is not approved to make changes.title')).toBe(expectedTitle);
  });

  it.each([
    ['English', API_ERROR_TRANSLATIONS_EN, 'Meter cannot be shared'],
    ['German', API_ERROR_TRANSLATIONS_DE, 'Zähler nicht teilbar'],
  ])('explains a meter that cannot be shared in %s', (_locale, translations, expectedTitle) => {
    const result = getTranslationKeyForApiError({
      error: { body: { message: 'METER_SHARING_UNSUPPORTED: Counter' } } as unknown as Error,
      t: (key: string) => key,
      tExists: (key: string) => getTranslation({ api: translations }, key) !== undefined,
      baseTranslationKey: 'api',
    });

    expect(result.key).toBe('api.METER_SHARING_UNSUPPORTED');
    expect(result.errorMessage).toBe('Counter');
    expect(getTranslation(translations, 'METER_SHARING_UNSUPPORTED.title')).toBe(expectedTitle);
    expect(getTranslation(translations, 'METER_SHARING_UNSUPPORTED.description')).toContain('{{error}}');
  });

  it.each([
    ['English', API_ERROR_TRANSLATIONS_EN, 'Duration estimate required'],
    ['German', API_ERROR_TRANSLATIONS_DE, 'Dauerschätzung erforderlich'],
  ])('translates a coded session duration error by its code in %s', (_locale, translations, expectedTitle) => {
    const result = getTranslationKeyForApiError({
      error: {
        body: { message: 'This machine requires an estimate', code: 'SESSION_DURATION_ESTIMATE_REQUIRED' },
      } as unknown as Error,
      t: (key: string) => key,
      tExists: (key: string) => getTranslation({ api: translations }, key) !== undefined,
      baseTranslationKey: 'api',
    });

    expect(result.key).toBe('api.SESSION_DURATION_ESTIMATE_REQUIRED');
    expect(getTranslation({ api: translations }, `${result.key}.title`)).toBe(expectedTitle);
  });
});

describe('isNetworkRestrictedError', () => {
  it.each([
    [{ body: { message: 'NETWORK_RESTRICTED', code: 'NETWORK_RESTRICTED', action: 'usage.start' } }, true],
    [{ body: { code: 'NETWORK_RESTRICTED' } }, true],
    [{ body: { message: 'START_BLOCKED' } }, false],
    [{ body: undefined }, false],
    [undefined, false],
  ])('recognises the network restriction refusal in %j', (error, expected) => {
    expect(isNetworkRestrictedError(error)).toBe(expected);
  });

  it.each([
    ['English', API_ERROR_TRANSLATIONS_EN, 'Only available from the local network'],
    ['German', API_ERROR_TRANSLATIONS_DE, 'Nur aus dem lokalen Netzwerk verfügbar'],
  ])('translates NETWORK_RESTRICTED in %s', (_locale, translations, expectedTitle) => {
    const result = getTranslationKeyForApiError({
      error: { body: { message: 'NETWORK_RESTRICTED', code: 'NETWORK_RESTRICTED' } } as unknown as Error,
      t: (key: string) => key,
      tExists: (key: string) => getTranslation({ api: translations }, key) !== undefined,
      baseTranslationKey: 'api',
    });
    expect(result.key).toBe('api.NETWORK_RESTRICTED');
    expect(getTranslation({ api: translations }, `${result.key}.title`)).toBe(expectedTitle);
  });
});

describe('getLicenseRefusal', () => {
  const apiError = (status: number, body: unknown) =>
    new ApiError(
      { method: 'POST', url: '/api/x' },
      { body, ok: false, status, statusText: '', url: '/api/x' },
      'Forbidden',
    );

  it.each(Object.values(LicenseRefusalCode))('reads a 403 with the code %s', (code) => {
    const error = apiError(403, { code, message: code, modules: ['sso'], usageLimits: ['users', 3] });
    expect(getLicenseRefusal(error)).toEqual({ code, modules: ['sso'], usageLimits: ['users'] });
    expect(isLicenseRefusal(error)).toBe(true);
  });

  it('defaults missing details to empty lists', () => {
    expect(getLicenseRefusal(apiError(403, { code: LicenseRefusalCode.NotValid }))).toEqual({
      code: LicenseRefusalCode.NotValid,
      modules: [],
      usageLimits: [],
    });
  });

  it.each([
    ['a plain permission 403', apiError(403, { statusCode: 403, message: 'Forbidden resource' })],
    ['the add-key code', apiError(403, { code: 'LICENSE_KEY_INVALID' })],
    ['a license code on another status', apiError(400, { code: LicenseRefusalCode.KeyNotConfigured })],
    ['a non-API error', new Error('Forbidden')],
    ['nothing', undefined],
  ])('is null for %s', (_name, error) => {
    expect(getLicenseRefusal(error)).toBeNull();
    expect(isLicenseRefusal(error)).toBe(false);
  });
});

describe('failures without a message of their own', () => {
  afterEach(() => useTranslationState.setState({ language: 'en' }));

  const translate = (error: unknown, translations: Record<string, unknown> = API_ERROR_TRANSLATIONS_EN) =>
    getTranslationKeyForApiError({
      error: error as Error,
      t: (key: string) => key,
      tExists: (key: string) => getTranslation({ api: translations }, key) !== undefined,
      baseTranslationKey: 'api',
    });
  const response = (status: number, body: unknown, message: string) =>
    Object.assign(new Error(message), { status, body });

  it.each([
    'Failed to fetch',
    'Failed to fetch (example.test)',
    'NetworkError when attempting to fetch resource.',
    'Load failed',
  ])('says the server could not be reached for "%s"', (message) => {
    expect(translate(new TypeError(message)).key).toBe('api.NetworkError');
    expect(getApiErrorMessage(new TypeError(message))).toBe(API_ERROR_TRANSLATIONS_EN.NetworkError.description);
    useTranslationState.setState({ language: 'de' });
    expect(getApiErrorMessage(new TypeError(message))).toBe(API_ERROR_TRANSLATIONS_DE.NetworkError.description);
  });

  it('leaves a programming error alone', () => {
    const error = new TypeError("Cannot read properties of undefined (reading 'id')");
    expect(getApiErrorMessage(error)).toBe(error.message);
    expect(translate(error).key).toBe('api.generic');
  });

  it.each([
    ['the default answer', response(500, { message: 'Internal server error' }, 'Internal Server Error')],
    ['an HTML body', response(502, '<html>Bad Gateway</html>', 'Bad Gateway')],
    ['an empty body', response(503, {}, 'Service Unavailable')],
    ['an unknown status', response(520, '', 'Request failed with status 520')],
  ])('says the server has a problem for %s', (_name, error) => {
    expect(translate(error).key).toBe('api.ServerError');
    expect(getApiErrorMessage(error)).toBe(API_ERROR_TRANSLATIONS_EN.ServerError.description);
  });

  it('keeps the fallback of a screen that says what became of the action', () => {
    const tExists = (key: string) => key === 'api.NetworkError';
    const options = { t: (key: string) => key, tExists, baseTranslationKey: 'api' };
    const error = new TypeError('Failed to fetch');
    expect(getTranslationKeyForApiError({ ...options, error, fallbackKey: 'NOT_SAVED' }).key).toBe('api.NOT_SAVED');
    for (const fallbackKey of ['generic', 'unexpectedError']) {
      expect(getTranslationKeyForApiError({ ...options, error, fallbackKey }).key).toBe('api.NetworkError');
    }
  });

  it('keeps specific messages and unknown 4xx messages', () => {
    const known = response(503, { message: 'EmailSendFailed' }, 'Service Unavailable');
    expect(translate(known).key).toBe('api.EmailSendFailed');
    const specific = response(500, { message: 'Disk full on /data' }, 'Internal Server Error');
    expect(translate(specific)).toEqual({ key: 'api.generic', errorMessage: 'Disk full on /data' });
    const refused = response(404, {}, 'Not Found');
    expect(getApiErrorMessage(refused)).toBe('Not Found');
  });
});
