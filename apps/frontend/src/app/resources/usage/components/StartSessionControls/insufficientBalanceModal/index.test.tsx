import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { InsufficientBalanceModal } from './index';

const license = vi.hoisted(() => ({ status: 'licensed' }));
vi.mock('../../../../../../components/licenseRefusal/useModuleLicense', () => ({
  useModuleLicense: () => ({ status: license.status, refusal: null }),
}));
vi.mock('../../../../../billing/dashboard/topup', () => ({ BillingDashboardTopupCard: () => <p>top up</p> }));

afterEach(cleanup);

it.each([
  ['licensed', true],
  ['unknown', true],
  ['missing', false],
])('offers the top-up with billing %s: %s', (status, isShown) => {
  license.status = status;
  render(<InsufficientBalanceModal isOpen onClose={vi.fn()} />);
  expect(screen.queryByText('top up') !== null).toBe(isShown);
});
