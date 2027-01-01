import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { VerifyEmailStep } from './index';

afterEach(cleanup);

const step = (props: Partial<Parameters<typeof VerifyEmailStep>[0]>) => (
  <MemoryRouter initialEntries={['/first-time-setup']}>
    <Routes>
      <Route
        path="/first-time-setup"
        element={<VerifyEmailStep isFinished={false} isActive wasRefused={false} {...props} />}
      />
      <Route path="/" element={<p>Sign-in page</p>} />
    </Routes>
  </MemoryRouter>
);

it('asks for the confirmation first and offers the correction, not a sign-in that would fail', async () => {
  const correct = vi.fn();
  render(step({ onCorrectAdminDetails: correct }));
  expect(screen.getByRole('status')).toHaveTextContent('We sent a confirmation email');
  expect(screen.queryByRole('button', { name: 'Go to sign in' })).not.toBeInTheDocument();
  await userEvent.setup().click(screen.getByText(/Correct your admin details/));
  expect(correct).toHaveBeenCalledOnce();
});

it('leads to the sign-in once the address is confirmed', async () => {
  const view = render(step({ onCorrectAdminDetails: vi.fn() }));
  view.rerender(step({ isFinished: true, onCorrectAdminDetails: vi.fn() }));
  expect(screen.getByRole('status')).toHaveTextContent('The setup is complete');
  expect(screen.queryByText(/Correct your admin details/)).not.toBeInTheDocument();
  await userEvent.setup().click(screen.getByRole('button', { name: 'Go to sign in' }));
  expect(screen.getByText('Sign-in page')).toBeInTheDocument();
});

it('explains why it opened when someone else created the administrator', () => {
  const view = render(step({ wasRefused: true }));
  expect(screen.getByRole('status')).toHaveTextContent(/administrator already exists/i);
  // One notice: both say that the address must be confirmed first.
  expect(screen.getByRole('status')).not.toHaveTextContent('We sent a confirmation email');
  view.rerender(step({ wasRefused: true, isFinished: true }));
  expect(screen.getByRole('status')).not.toHaveTextContent(/already exists/i);
});

it('takes the focus when it opens by itself', () => {
  const { container } = render(step({}));
  expect(container.querySelector('[tabindex="-1"]')).toHaveFocus();
});
