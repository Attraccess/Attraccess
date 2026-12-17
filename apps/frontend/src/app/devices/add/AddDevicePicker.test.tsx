import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { AddDevicePicker } from './AddDevicePicker';

const options = vi.hoisted(() => ({ entries: [] as object[] }));
vi.mock('./useAddOptions', async (original) => ({
  ...(await original<typeof import('./useAddOptions')>()),
  useAddOptions: () => options.entries,
}));

const entry = (provider: string, providerName: string, key: string, title: string) => ({
  provider,
  providerName,
  owner: {},
  option: { key, title, description: `About ${title}`, icon: null, render: () => null },
});
const show = (onClose = vi.fn()) =>
  render(
    <MemoryRouter>
      <AddDevicePicker isOpen onClose={onClose} />
    </MemoryRouter>,
  );
afterEach(cleanup);

it('lists the options grouped by provider and links to their add pages', () => {
  options.entries = [entry('shelly', 'Shelly', 'find', 'Find devices'), entry('wago', 'WAGO', 'claim', 'Claim')];
  show();
  expect(screen.getByRole('heading', { name: 'Shelly' })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: /Find devices/ })).toHaveAttribute('href', '/devices/new/shelly/find');
  expect(screen.getByRole('link', { name: /Claim/ })).toHaveAttribute('href', '/devices/new/wago/claim');
});

it('narrows the options by the search and says when nothing matches', async () => {
  options.entries = [entry('shelly', 'Shelly', 'find', 'Find devices'), entry('wago', 'WAGO', 'claim', 'Claim')];
  show();
  await userEvent.type(screen.getByRole('searchbox'), 'claim');
  expect(screen.queryByRole('link', { name: /Find devices/ })).toBeNull();
  await userEvent.type(screen.getByRole('searchbox'), 'zzz');
  expect(screen.getByText('Nothing matches your search.')).toBeInTheDocument();
});

it('says when nothing can be added', () => {
  options.entries = [];
  show();
  expect(screen.getByText(/Nothing can be added/)).toBeInTheDocument();
});

it('closes when an option is opened', async () => {
  options.entries = [entry('shelly', 'Shelly', 'find', 'Find devices')];
  const onClose = vi.fn();
  show(onClose);
  await userEvent.click(screen.getByRole('link', { name: /Find devices/ }));
  expect(onClose).toHaveBeenCalled();
});
