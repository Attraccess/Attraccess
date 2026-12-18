// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useEffect, useState } from 'react';
import { MemoryRouter, useLocation, useSearchParams } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import type { UserIdentity } from '@attraccess/plugins-frontend-ui';
import { BillingAdministrationPage } from './index';
vi.mock('../../../hooks/useAuth', () => ({ useAuth: () => ({ isAuthenticated: true }) }));

vi.mock('@attraccess/plugins-frontend-ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@attraccess/plugins-frontend-ui')>()),
  useTranslations: () => ({ t: (key: string) => key }),
  PageHeader: ({ title }: { title: string }) => <h2>{title}</h2>,
  UserSearch: function UserSearch({ onSelectionChange }: { onSelectionChange: (user: UserIdentity | null) => void }) {
    // Like the real search, it reports its selection from an effect, also the empty one when it mounts.
    const [selected, setSelected] = useState<UserIdentity | null>(null);
    useEffect(() => onSelectionChange(selected), [selected, onSelectionChange]);
    return (
      <>
        <button onClick={() => setSelected({ id: 1, username: 'ada' } as UserIdentity)}>Select ada</button>
        <button onClick={() => setSelected({ id: 2, username: 'bob' } as UserIdentity)}>Select bob</button>
      </>
    );
  },
}));
const license = vi.hoisted(() => ({ modules: ['billing'] }));
vi.mock('@attraccess/react-query-client', () => ({
  useGetLicenseInformation: () => ({ data: { valid: true, modules: license.modules }, isPending: false }),
}));
vi.mock('../../../components/licenseRefusal/ModuleNotLicensedPage', () => ({
  ModuleNotLicensedPage: ({ refusal, title }: { refusal: { code: string; modules: string[] }; title?: string }) => (
    <div data-testid="not-licensed">
      {title}: {refusal.code} {refusal.modules.join()}
    </div>
  ),
}));
vi.mock('./manualTransactions', () => ({ ManualTransactionsCard: () => null }));
vi.mock('./billingFactor', () => ({ ManageBillingFactorCard: () => null }));
vi.mock('../dashboard/summary', () => ({
  SummaryCard: function SummaryCard({ userId }: { userId: number }) {
    const [, setSearchParams] = useSearchParams();
    return (
      <button
        onClick={() =>
          setSearchParams((current) => {
            const next = new URLSearchParams(current);
            next.set('transactions.page', '3');
            return next;
          })
        }
      >
        Transactions of {userId}: go to page 3
      </button>
    );
  },
}));

afterEach(() => {
  cleanup();
  license.modules = ['billing'];
});

function Location() {
  return <output data-testid="location">{decodeURIComponent(useLocation().search)}</output>;
}

it("opens another user's transactions on their first page and keeps the sort", async () => {
  render(
    <MemoryRouter initialEntries={['/billing/administration?transactions.sort=amount:asc']}>
      <BillingAdministrationPage />
      <Location />
    </MemoryRouter>,
  );

  await userEvent.click(screen.getByRole('button', { name: 'Select ada' }));
  await userEvent.click(screen.getByRole('button', { name: 'Transactions of 1: go to page 3' }));
  expect(screen.getByTestId('location')).toHaveTextContent('?transactions.sort=amount:asc&transactions.page=3');

  // Selecting the same user again keeps the page.
  await userEvent.click(screen.getByRole('button', { name: 'Select ada' }));
  expect(screen.getByTestId('location')).toHaveTextContent('?transactions.sort=amount:asc&transactions.page=3');

  await userEvent.click(screen.getByRole('button', { name: 'Select bob' }));
  expect(screen.getByRole('button', { name: 'Transactions of 2: go to page 3' })).toBeInTheDocument();
  expect(screen.getByTestId('location')).toHaveTextContent(/^\?transactions\.sort=amount:asc$/);
});

it('keeps the page from the address while no user is selected yet', () => {
  render(
    <MemoryRouter initialEntries={['/billing/administration?transactions.page=2']}>
      <BillingAdministrationPage />
      <Location />
    </MemoryRouter>,
  );
  expect(screen.getByTestId('location')).toHaveTextContent('?transactions.page=2');
});

it('explains a missing billing module instead of the user search and its cards', () => {
  license.modules = [];
  render(
    <MemoryRouter initialEntries={['/billing/administration']}>
      <BillingAdministrationPage />
    </MemoryRouter>,
  );
  expect(screen.getByTestId('not-licensed')).toHaveTextContent('title: LICENSE_MODULE_MISSING billing');
  expect(screen.queryByRole('button', { name: 'Select ada' })).toBeNull();
});
