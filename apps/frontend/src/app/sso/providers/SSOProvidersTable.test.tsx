import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SsoProvider } from '@attraccess/react-query-client';
import { useTranslationState } from '@attraccess/plugins-frontend-ui';
import { SSOProvidersTable } from './SSOProvidersTable';

const provider = { id: 7, name: 'Company', type: 'OIDC' } as SsoProvider;

describe('SSOProvidersTable', () => {
  afterEach(() => {
    cleanup();
    useTranslationState.setState({ language: 'en' });
  });

  it('names the row actions menu after the provider and edits from it', async () => {
    const onEdit = vi.fn();
    render(<SSOProvidersTable providers={[provider]} onEdit={onEdit} onDelete={vi.fn()} />, { wrapper: MemoryRouter });

    await userEvent.click(screen.getByRole('button', { name: 'Actions for Company' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Edit' }));
    expect(onEdit).toHaveBeenCalledWith(provider);
  });

  it('asks its owner to delete the provider', async () => {
    const onDelete = vi.fn();
    render(<SSOProvidersTable providers={[provider]} onEdit={vi.fn()} onDelete={onDelete} />, {
      wrapper: MemoryRouter,
    });

    await userEvent.click(screen.getByRole('button', { name: 'Actions for Company' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Delete' }));
    expect(onDelete).toHaveBeenCalledWith(provider);
  });

  it('names the row actions menu in German', () => {
    useTranslationState.setState({ language: 'de' });
    render(<SSOProvidersTable providers={[provider]} onEdit={vi.fn()} onDelete={vi.fn()} />, { wrapper: MemoryRouter });

    expect(screen.getByRole('button', { name: 'Aktionen für Company' })).toBeInTheDocument();
  });

  it('keeps quotes and ampersands in the provider name as typed', () => {
    const named = { ...provider, name: `Max's Keycloak & Co` } as SsoProvider;
    render(<SSOProvidersTable providers={[named]} onEdit={vi.fn()} onDelete={vi.fn()} />, { wrapper: MemoryRouter });

    expect(screen.getByRole('button', { name: `Actions for Max's Keycloak & Co` })).toBeInTheDocument();
  });
});
