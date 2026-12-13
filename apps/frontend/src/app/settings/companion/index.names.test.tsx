import { cleanup, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { CompanionSettingsPage } from './index';

// Separate from index.test.tsx, which mocks translations: this renders the real catalog and I18nTransComponent.

const deviceName = 'R&D <Lab> <bold>PC</bold>';

vi.mock('@attraccess/react-query-client', () => ({
  UseListCompanionDevicesKeyFn: () => ['devices'],
  useListCompanionDevices: () => ({
    data: [{ id: 7, name: deviceName, lastConnection: '2026-11-28T10:00:00Z' }],
    isLoading: false,
  }),
  useGetCompanionVersions: () => ({ data: undefined, isLoading: false }),
  useGetCompanionDevice: () => ({ data: undefined }),
  useRenameCompanionDevice: () => ({ mutate: vi.fn() }),
  useDeleteCompanionDevice: () => ({ mutateAsync: vi.fn() }),
  useDevicesGetFlows: () => ({ data: { flows: [] }, isFetching: false, isError: false }),
}));
vi.mock('@tanstack/react-query', () => ({ useQueryClient: () => ({ invalidateQueries: vi.fn() }) }));
vi.mock('../../../components/toastProvider', () => ({
  useToastMessage: () => ({ success: vi.fn(), error: vi.fn() }),
}));
vi.mock('../../../api', () => ({ getBaseUrl: () => 'https://api.example.test' }));

afterEach(cleanup);

it('shows a tag-shaped device name verbatim in the delete confirmation (ATT-1105)', async () => {
  render(
    <MemoryRouter>
      <CompanionSettingsPage />
    </MemoryRouter>,
  );

  await userEvent.click(screen.getByRole('button', { name: `Actions for ${deviceName}` }));
  await userEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));

  const dialog = await screen.findByRole('alertdialog');
  const strongs = dialog.querySelectorAll('strong');
  expect(strongs).toHaveLength(1);
  expect(strongs[0].textContent).toBe(deviceName);
  expect(within(dialog).getByText(/Are you sure you want to delete/).textContent).toBe(
    `Are you sure you want to delete ${deviceName}? Its token will be revoked and any active connection will be terminated.`,
  );
});
