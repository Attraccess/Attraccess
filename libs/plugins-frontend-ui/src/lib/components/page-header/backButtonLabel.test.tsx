import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it } from 'vitest';
import { useTranslationState } from '../../i18n';
import { PageHeader } from './index';

// The real catalogs, unlike index.test.tsx which mocks the translations.
afterEach(() => {
  cleanup();
  useTranslationState.setState({ language: 'en', explicitLanguage: undefined });
});

const renderHeader = () =>
  render(
    <MemoryRouter>
      <PageHeader title="Details" backTo="/previous" />
    </MemoryRouter>,
  );

it('labels the back button in English', () => {
  useTranslationState.setState({ language: 'en', explicitLanguage: 'en' });
  renderHeader();
  expect(screen.getByRole('button', { name: 'Go back' })).toBeInTheDocument();
});

it('labels the back button in German', () => {
  useTranslationState.setState({ language: 'de', explicitLanguage: 'de' });
  renderHeader();
  expect(screen.getByRole('button', { name: 'Zurück' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Go back' })).toBeNull();
});
