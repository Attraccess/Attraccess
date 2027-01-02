// Covers the history tab.
// FEATURE: WAGO controller history lists the versions, says why one was rejected and restores into the editor.
import { useTranslationState } from '@attraccess/plugins-frontend-ui';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ControllerHistory } from '../src/front-panel/ControllerHistory';

const api = vi.hoisted(() => ({ list: vi.fn(), restore: vi.fn() }));
vi.mock('../src/api/client', async (original) => ({
  ...(await original<typeof import('../src/api/client')>()),
  listConfigurationRevisions: api.list,
  restoreConfigurationRevision: api.restore,
}));

const channel = {
  id: 'output2',
  physicalPointId: 'relay2',
  profile: 'generic-digital-output',
  capabilities: ['output'],
  disconnectPolicy: { mode: 'hold' },
};
const snapshot = {
  version: 1,
  physicalPoints: [{ id: 'relay2', hardwareProfile: '751-9301', channel: 1 }],
  logicalChannels: [channel],
};
const draft = { controllerId: 1, snapshot: JSON.stringify(snapshot), presetProvenance: null, updatedAt: 'now' };
const revision = (number: number, state: string, extra: Record<string, unknown> = {}) => ({
  revision: number,
  contentHash: `hash-${number}`,
  state,
  active: false,
  rejectionErrors: null,
  publishedAt: '2026-09-30T10:00:00.000Z',
  reportedAt: null,
  ...extra,
});
const rejected = revision(3, 'rejected', {
  rejectionErrors: JSON.stringify([
    { path: '$.logicalChannels[0]', code: 'unsupported_capability', message: 'The controller cannot drive this.' },
  ]),
  snapshot: JSON.stringify(snapshot),
  presetProvenance: JSON.stringify({ editor: { names: { output2: 'Air assist' }, presets: [] } }),
});
const page = (revisions: object[], offset = 0) => ({ revisions, offset, limit: 20 });

let client: QueryClient;
function Path() {
  return <output aria-label="path">{useLocation().pathname}</output>;
}
function renderHistory(deviceId = '1') {
  return render(
    <MemoryRouter initialEntries={['/devices/wago/1/history']}>
      <QueryClientProvider client={client}>
        <ControllerHistory deviceId={deviceId} />
        <Path />
      </QueryClientProvider>
    </MemoryRouter>,
  );
}
const restoreButton = (number: number) => screen.queryByRole('button', { name: `Restore version ${number}` });

beforeEach(() => {
  vi.clearAllMocks();
  useTranslationState.getState().setLanguage('en');
  client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  api.list.mockResolvedValue(page([rejected, revision(2, 'applied', { active: true }), revision(1, 'applied')]));
  api.restore.mockResolvedValue(draft);
});
afterEach(() => {
  cleanup();
  client.clear();
});

describe('history page', () => {
  it('lists the versions with their state and why the controller rejected one', async () => {
    renderHistory();
    expect(await screen.findByText('Version 3')).toBeTruthy();
    expect(screen.getByText('Version 3').parentElement?.textContent).toBe('Version 3 · Rejected by the controller');
    expect(screen.getByText('Version 2').parentElement?.textContent).toBe('Version 2 · Active');
    expect(screen.getByText('Version 1').parentElement?.textContent).toBe('Version 1');
    expect(screen.getByText(/Air assist: The controller cannot drive this\./)).toBeTruthy();
  });

  it('offers Restore for every version but the active one', async () => {
    renderHistory();
    await screen.findByText('Version 3');
    expect(restoreButton(3)).toBeTruthy();
    expect(restoreButton(2)).toBeNull();
    expect(restoreButton(1)).toBeTruthy();
  });

  it('loads a restored version into the editor', async () => {
    renderHistory();
    await screen.findByText('Version 1');
    fireEvent.click(restoreButton(1) as HTMLElement);
    await waitFor(() =>
      expect(screen.getByRole('status', { name: 'path' }).textContent).toBe('/devices/wago/1/configuration'),
    );
    expect(api.restore).toHaveBeenCalledWith(1, 1);
    expect(client.getQueryData(['wago', 'configuration-draft', 1])).toEqual(draft);
  });

  it('says why restoring failed and stays on the history', async () => {
    api.restore.mockRejectedValue(new Error('Revision 1 is gone'));
    renderHistory();
    await screen.findByText('Version 1');
    fireEvent.click(restoreButton(1) as HTMLElement);
    expect(await screen.findByText('Revision 1 is gone')).toBeTruthy();
    expect(screen.getByRole('status', { name: 'path' }).textContent).toBe('/devices/wago/1/history');
  });

  it('shows a readable message when nothing was applied yet', async () => {
    api.list.mockResolvedValue(page([]));
    renderHistory();
    expect(await screen.findByText('No versions yet.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Older versions' })).toBeNull();
  });

  it('shows the load error instead of a blank list', async () => {
    api.list.mockRejectedValue(new Error('Controller unreachable'));
    renderHistory();
    expect(await screen.findByText(/Controller unreachable/)).toBeTruthy();
  });

  it('pages through the versions twenty at a time', async () => {
    const versions = (from: number, count: number) =>
      Array.from({ length: count }, (_, index) => revision(from - index, 'applied'));
    api.list.mockImplementation(async (_id: number, offset: number) =>
      page(offset === 0 ? versions(25, 20) : versions(5, 5), offset),
    );
    renderHistory();
    expect(await screen.findByText('Version 25')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Older versions' }));
    expect(await screen.findByText('Version 5')).toBeTruthy();
    expect(api.list).toHaveBeenLastCalledWith(1, 20);
    expect(screen.getByRole('button', { name: 'Older versions' }).hasAttribute('disabled')).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Newer versions' }));
    expect(await screen.findByText('Version 25')).toBeTruthy();
  });

  it('says when the rejection details cannot be read', async () => {
    api.list.mockResolvedValue(page([{ ...rejected, rejectionErrors: '{"not":"a list"}' }]));
    renderHistory();
    expect(await screen.findByText(/could not be read/)).toBeTruthy();
  });

  it('rejects an invalid controller id', async () => {
    renderHistory('0');
    expect((await screen.findByRole('alert')).textContent).toBe('Invalid controller.');
  });
});
