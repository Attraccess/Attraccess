import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { FlowsUsingDevice } from './FlowsUsingDevice';

const state = vi.hoisted(() => ({ answer: {} as object, ask: vi.fn() }));
vi.mock('@attraccess/react-query-client', async (original) => ({
  ...(await original<typeof import('@attraccess/react-query-client')>()),
  useDevicesGetFlows: (options: object) => {
    state.ask(options);
    return state.answer;
  },
}));
afterEach(cleanup);

const show = (answer: object) => {
  state.answer = answer;
  render(
    <MemoryRouter>
      <FlowsUsingDevice provider="custom" deviceId="d" uses={{ action: 'on' }} />
    </MemoryRouter>,
  );
};

it('lists the flows with their resource and marks those that are switched off', () => {
  const flows = [
    { id: 1, name: 'Night', enabled: false, resourceId: null, resourceName: null },
    { id: 2, name: 'Start', enabled: true, resourceId: 5, resourceName: 'Laser' },
    { id: 3, name: 'Old', enabled: true, stopped: true, resourceId: null, resourceName: null },
  ];
  show({ data: { flows } });
  expect(state.ask).toHaveBeenCalledWith({ path: { provider: 'custom', deviceId: 'd' }, query: { action: 'on' } });
  expect(screen.getByText(/^3 flows use it/)).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Night' }).closest('li')).toHaveTextContent('switched off');
  expect(screen.getByRole('link', { name: 'Old' }).closest('li')).toHaveTextContent('stopped until it is repaired');
  const inResource = screen.getByRole('link', { name: 'Start (Laser)' });
  expect(inResource).toHaveAttribute('href', '/resources/5/flows/2');
  expect(inResource).toHaveAttribute('target', '_blank');
  expect(screen.getByRole('link', { name: 'Night' })).toHaveAttribute('href', '/devices/flows/1');
});

it('says when it is still asking, when nothing uses it and when that could not be found out', () => {
  show({ isFetching: true });
  expect(screen.getByText(/Checking which flows/)).toBeInTheDocument();
  cleanup();
  show({ data: { flows: [] } });
  expect(screen.getByText('No flow uses it.')).toBeInTheDocument();
  cleanup();
  show({ isError: true });
  expect(screen.getByText('The flows could not be checked')).toBeInTheDocument();
});
