import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SSOProvidersList } from './SSOProvidersList';

vi.mock('react-router-dom', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-router-dom')>()),
  useNavigate: () => vi.fn(),
}));
vi.mock('@attraccess/react-query-client', () => ({
  useGetAllSsoProviders: () => ({ data: [{ id: 7, name: 'Company', type: 'OIDC' }] }),
}));
vi.mock('./DeleteSSOProviderModal', () => ({
  DeleteSSOProviderModal: ({ provider, onClose }: { provider: { name: string }; onClose: () => void }) => (
    <button onClick={onClose}>dialog for {provider.name}</button>
  ),
}));

describe('SSOProvidersList', () => {
  afterEach(cleanup);

  it('opens the deletion dialog for the chosen provider and closes it again', async () => {
    render(
      <MemoryRouter>
        <SSOProvidersList />
      </MemoryRouter>,
    );
    expect(screen.queryByText(/dialog for/)).toBeNull();

    await userEvent.click(screen.getByRole('button', { name: 'Actions for Company' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Delete' }));
    await userEvent.click(await screen.findByRole('button', { name: 'dialog for Company' }));

    await waitFor(() => expect(screen.queryByText(/dialog for/)).toBeNull());
  });
});
