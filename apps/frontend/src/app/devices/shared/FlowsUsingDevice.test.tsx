import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { DeviceReadingText } from './DeviceReadingText';
import { deviceReasonText } from './deviceReasonText';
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
  expect(screen.getByRole('link', { name: 'Start (Laser)' })).toHaveAttribute('href', '/resources/5/flows/2');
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

it('never shows a missing value as 0 or off', () => {
  const reading = { available: false, value: null, reason: 'timeout', lastKnown: { value: 0, observedAt: null } };
  const { container } = render(
    <DeviceReadingText kind={{ type: 'number', unit: 'W' }} reading={reading as never} isDetailed />,
  );
  expect(container).toHaveTextContent('Not available: There was no answer in time');
  expect(container).toHaveTextContent('last known: 0 W');
});

it('shows choices by name, and on and off in words', () => {
  const options = [{ value: 'eco', name: { en: 'Economy', de: 'Sparen' } }];
  const read = (value: unknown) => ({ available: true, value, reason: null, lastKnown: null }) as never;
  const { container } = render(
    <>
      <DeviceReadingText kind={{ type: 'enum', options }} reading={read('eco')} />
      <DeviceReadingText kind={{ type: 'boolean' }} reading={read(false)} />
    </>,
  );
  expect(container).toHaveTextContent('EconomyOff');
});

it('shows a reason nobody knows as it is', () => {
  expect(deviceReasonText('HTTP 404', 'de')).toBe('HTTP 404');
  expect(deviceReasonText('nothing_yet', 'de')).toBe('Noch nichts zu melden');
  expect(deviceReasonText(null, 'en')).toBeNull();
});
