import '@testing-library/jest-dom/vitest';
import { ApiError } from '@attraccess/react-query-client';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { ApiErrorAlert } from './ApiErrorAlert';

const language = vi.hoisted(() => ({ current: 'en' as 'en' | 'de' }));
vi.mock('@attraccess/plugins-frontend-ui', async (original) => {
  const actual = await original<typeof import('@attraccess/plugins-frontend-ui')>();
  return {
    ...actual,
    useTranslations: (texts: Parameters<typeof actual.useTranslations>[0]) =>
      actual.useTranslations({ en: texts[language.current], de: texts[language.current] }),
  };
});
afterEach(cleanup);

it.each<['en' | 'de', string, RegExp]>([
  ['en', 'First-time setup is already complete', /sign in/i],
  ['de', 'First-time setup is already complete', /Melden Sie sich mit Ihrem Konto an/],
  ['en', 'First-time setup is no longer available', /administrator already exists/i],
  ['de', 'First-time setup is no longer available', /Administrator/],
])('explains in %s: %s', (lang, message, text) => {
  language.current = lang;
  const error = new ApiError(
    { method: 'POST', url: '/' },
    { url: '/', ok: false, status: 403, statusText: '', body: { message, statusCode: 403 } },
    message,
  );
  render(<ApiErrorAlert error={error} />);
  expect(screen.getByRole('alert')).toHaveTextContent(text);
  expect(screen.getByRole('alert')).not.toHaveTextContent(message);
  expect(screen.getByRole('alert')).not.toHaveTextContent(/server error|serverfehler/i);
});
