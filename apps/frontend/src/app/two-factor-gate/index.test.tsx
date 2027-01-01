import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { TwoFactorGate } from './index';

const gate = vi.hoisted(() => ({ shouldShow: true }));
vi.mock('../../hooks/useTwoFactorGate', () => ({ useTwoFactorGate: () => gate }));
vi.mock('../../hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 1 } }) }));
vi.mock('../account/two-factor', () => ({ TwoFactorCard: () => <p>Two-factor setup</p> }));
vi.mock('../../components/SignedOutControls', () => ({ SignedOutControls: () => <button>Controls</button> }));
afterEach(cleanup);

it('has the page controls itself while it stands in front of the app', () => {
  gate.shouldShow = true;
  render(<TwoFactorGate>App</TwoFactorGate>);
  expect(screen.getByText('Two-factor setup')).toBeInTheDocument();
  expect(screen.getAllByRole('button', { name: 'Controls' })).toHaveLength(1);
  expect(screen.queryByText('App')).toBeNull();
});
it('adds nothing to the app once no setup is required', () => {
  gate.shouldShow = false;
  render(<TwoFactorGate>App</TwoFactorGate>);
  expect(screen.getByText('App')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Controls' })).toBeNull();
});
