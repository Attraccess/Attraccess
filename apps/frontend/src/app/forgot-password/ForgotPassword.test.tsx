import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { ForgotPassword } from './ForgotPassword';
import { TestWrapper } from '../../test-utils/wrappers';

const auth = vi.hoisted(() => ({ isAuthenticated: false }));

vi.mock('../../hooks/useAuth', () => ({ useAuth: () => auth }));
vi.mock('@attraccess/react-query-client', () => ({
  useRequestPasswordReset: () => ({ mutate: vi.fn(), isPending: false }),
}));

const open = () =>
  render(
    <TestWrapper
      initialRoute="/forgot-password"
      routes={
        <>
          <Route path="/forgot-password" element={<ForgotPassword />} />
          <Route path="/" element={<p>start page</p>} />
        </>
      }
    />,
  );

afterEach(() => {
  auth.isAuthenticated = false;
  cleanup();
});

it('shows the form under its own heading and leads back to sign-in', async () => {
  open();

  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Password Reset');
  await userEvent.setup().click(screen.getByRole('button', { name: 'Back to sign in' }));
  expect(screen.getByText('start page')).toBeInTheDocument();
});

it('sends a signed-in visitor into the app', () => {
  auth.isAuthenticated = true;
  open();

  expect(screen.getByText('start page')).toBeInTheDocument();
});
