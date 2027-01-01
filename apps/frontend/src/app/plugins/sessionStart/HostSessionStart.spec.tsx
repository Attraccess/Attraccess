import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { PluginSessionStart, PluginSessionStartProvider } from '@attraccess/plugins-frontend-sdk';
import { beforeEach, expect, it, vi } from 'vitest';
import { HostSessionStart } from './HostSessionStart';

const state = vi.hoisted(() => ({
  resource: undefined as { id: number } | undefined,
  price: undefined as { short: string; meters?: string } | undefined,
  session: vi.fn(),
  refetch: vi.fn(),
  isError: false,
}));

vi.mock('../../../hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 3 } }) }));
vi.mock('@attraccess/react-query-client', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useGetOneResourceById: () => ({ data: state.resource, isError: state.isError, refetch: state.refetch }),
  useGetBillingBalance: (_args: unknown, _key: unknown, { enabled }: { enabled: boolean }) => ({
    data: enabled ? { value: 1250 } : undefined,
  }),
}));
vi.mock('../../resources/details/resourceBillingInfo/usePriceSummary', () => ({ usePriceSummary: () => state.price }));
vi.mock('../../resources/details/resourceBillingInfo/useResourceBilling', () => ({
  useResourceBilling: () => ({ currency: 'EUR', minorUnit: 2, applies: false }),
}));
vi.mock('../../resources/details/resourceBillingInfo/exampleCost', () => ({ exampleCost: () => null }));
vi.mock('../../resources/usage/resourceUsageSession', () => ({
  ResourceUsageSession: (props: { onOwnSession: () => void }) => {
    state.session(props);
    return <button onClick={props.onOwnSession}>Start session</button>;
  },
}));

beforeEach(() => {
  state.resource = { id: 7 };
  state.price = undefined;
  state.isError = false;
  state.session.mockClear();
});

const show = (onSession = vi.fn()) =>
  render(
    <PluginSessionStartProvider component={HostSessionStart}>
      <PluginSessionStart resourceId={7} onSession={onSession} fallback={<p>Not offered</p>} />
    </PluginSessionStartProvider>,
  );

it('offers plugins the session start of the resource page', () => {
  const onSession = vi.fn();
  show(onSession);
  expect(state.session).toHaveBeenCalledWith(
    expect.objectContaining({ headerless: true, resourceId: 7, resource: { id: 7 } }),
  );
  screen.getByRole('button', { name: 'Start session' }).click();
  expect(onSession).toHaveBeenCalledTimes(1);
  expect(screen.queryByText('Not offered')).toBeNull();
  expect(screen.queryByText('Price')).toBeNull();
});

it('tells the price and the balance before a paid session', () => {
  state.price = { short: '1 € + 0.25 €/min', meters: '+ 0.35 €/kWh' };
  show();
  expect(screen.getByText('1 € + 0.25 €/min + 0.35 €/kWh')).toBeInTheDocument();
  expect(screen.getByText('12.5 EUR')).toBeInTheDocument();
});

it('waits for the resource', () => {
  state.resource = undefined;
  show();
  expect(screen.queryByRole('button', { name: 'Start session' })).toBeNull();
  expect(screen.queryByText('Not offered')).toBeNull();
});

it('offers to try again when the resource cannot be loaded', () => {
  state.resource = undefined;
  state.isError = true;
  show();
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(state.refetch).toHaveBeenCalledTimes(1);
});
