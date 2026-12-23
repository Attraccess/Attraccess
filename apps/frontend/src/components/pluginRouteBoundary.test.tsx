import { render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { PluginRouteBoundary } from './pluginRouteBoundary';

const language = vi.hoisted(() => ({ value: 'en' }));
vi.mock('@attraccess/plugins-frontend-ui', () => ({
  useTranslations: (texts: Record<string, Record<string, string>>) => ({
    t: (key: string) => texts[language.value][key],
  }),
}));

function CrashingPage(): never {
  throw new Error('plugin page is broken');
}

afterEach(() => vi.restoreAllMocks());

it.each([
  ['en', 'This plugin page failed to load.'],
  ['de', 'Diese Plugin-Seite konnte nicht geladen werden.'],
])('replaces a crashed plugin page with a message in %s', (value, message) => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  language.value = value;

  render(
    <PluginRouteBoundary pluginName="demo">
      <CrashingPage />
    </PluginRouteBoundary>,
  );

  expect(screen.getByRole('alert')).toHaveTextContent(message);
});

it('shows a working plugin page', () => {
  render(<PluginRouteBoundary>plugin page</PluginRouteBoundary>);
  expect(screen.getByText('plugin page')).toBeInTheDocument();
});
