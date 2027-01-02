import '@testing-library/jest-dom/vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { beforeEach, expect, it, vi } from 'vitest';
import { useTranslationState } from '@attraccess/plugins-frontend-ui';
import { Providers } from '@attraccess/ui';
import { ToastProvider } from '../../../components/toastProvider';
import { useSignInMemory } from '../../unauthorized/useSignInMemory';
import { KioskLogin } from './KioskLogin';

vi.mock('../../../hooks/useAuth', () => ({
  useLogin: () => ({ mutate: vi.fn(), isPending: false, error: null, reset: vi.fn() }),
}));
vi.mock('@attraccess/react-query-client', () => ({
  useRequestPasswordReset: () => ({ mutate: vi.fn(), isPending: false }),
}));

function Address() {
  return <output data-testid="address">{useLocation().pathname}</output>;
}

const show = () =>
  render(
    <MemoryRouter initialEntries={['/kiosk/companion']}>
      <Providers>
        <ToastProvider>
          <KioskLogin />
          <Address />
        </ToastProvider>
      </Providers>
    </MemoryRouter>,
  );

beforeEach(() => {
  useSignInMemory.setState({ identifier: '' });
  useTranslationState.setState({ language: 'en' });
});

it('opens "Forgot password" in place, with the typed address and the focus, and never links out', async () => {
  const user = userEvent.setup();
  show();
  await user.type(screen.getByLabelText('Email or username'), 'jane@example.org');
  expect(screen.queryByRole('link')).toBeNull();
  expect(screen.queryByText('or')).toBeNull();
  // Password managers can fill the authenticator code here too.
  expect(document.querySelector('input[name="twoFactorCode"]')).toHaveAttribute('tabindex', '-1');

  await user.click(screen.getByRole('button', { name: 'Forgot password?' }));

  expect(screen.getByLabelText('Email address')).toHaveValue('jane@example.org');
  await waitFor(() => expect(screen.getByRole('heading', { level: 1 })).toHaveFocus());
  expect(screen.queryByRole('link')).toBeNull();
  await user.click(screen.getByRole('button', { name: 'Back to sign in' }));

  expect(screen.getByLabelText('Email or username')).toHaveValue('jane@example.org');
  await waitFor(() => expect(screen.getByRole('heading', { level: 1 })).toHaveFocus());
  expect(screen.getByTestId('address')).toHaveTextContent('/kiosk/companion');
});

it('does not show what an earlier visitor left behind', () => {
  useSignInMemory.setState({ identifier: 'somebody@example.org' });
  show();
  expect(screen.getByLabelText('Email or username')).toHaveValue('');
});
