import { render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { InsufficientBalanceModal } from './index';

const hidden = vi.hoisted(() => ({ value: false }));
vi.mock('../../../../../../components/licenseRefusal/useIsBillingHidden', () => ({
  useIsBillingHidden: () => hidden.value,
}));
vi.mock('../../../../../billing/dashboard/topup', () => ({
  BillingDashboardTopupCard: () => <div data-testid="top-up" />,
}));

beforeEach(() => {
  hidden.value = false;
});

it('offers a top-up', () => {
  render(<InsufficientBalanceModal isOpen onClose={vi.fn()} />);
  expect(screen.getByTestId('top-up')).toBeTruthy();
});

it('says nothing about balances or payments while billing is hidden', () => {
  hidden.value = true;
  render(<InsufficientBalanceModal isOpen onClose={vi.fn()} />);
  expect(screen.getByText('The session could not be started')).toBeTruthy();
  expect(screen.queryByTestId('top-up')).toBeNull();
  expect(document.body.textContent).not.toMatch(/balance|payment/i);
});
