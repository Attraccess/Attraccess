import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { AddDevicePage } from './AddDevicePage';

const options = vi.hoisted(() => ({ entries: [] as object[] }));
vi.mock('./useAddOptions', () => ({ useAddOptions: () => options.entries }));

const entry = {
  provider: 'shelly',
  providerName: 'Shelly',
  owner: { pluginName: null, manifestName: null },
  option: {
    key: 'find',
    title: 'Find Shelly devices',
    description: 'Search the network',
    icon: null,
    render: ({ onAdded, onCancel }: { onAdded: (id: string) => void; onCancel: () => void }) => (
      <div>
        <button onClick={() => onAdded('abc')}>Finish</button>
        <button onClick={onCancel}>Quit</button>
      </div>
    ),
  },
};

const show = (path: string) => {
  const router = createMemoryRouter(
    [
      { path: '/devices/new/:provider/:option', element: <AddDevicePage /> },
      { path: '*', element: <p>Elsewhere</p> },
    ],
    { initialEntries: [path] },
  );
  render(<RouterProvider router={router} />);
  return router;
};
afterEach(cleanup);

it('shows the steps of the option, and opens the new device when they finish', async () => {
  options.entries = [entry];
  const router = show('/devices/new/shelly/find');
  expect(screen.getByText('Add: Find Shelly devices')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Finish' }));
  expect(router.state.location.pathname).toBe('/devices/shelly/abc');
});

it('takes the person back to the choice on cancel', async () => {
  options.entries = [entry];
  const router = show('/devices/new/shelly/find');
  await userEvent.click(screen.getByRole('button', { name: 'Quit' }));
  expect(router.state.location.pathname).toBe('/devices/new');
});

it('says when no plugin offers the option', () => {
  options.entries = [];
  show('/devices/new/shelly/gone');
  expect(screen.getByText('This way to add a device does not exist')).toBeInTheDocument();
});
