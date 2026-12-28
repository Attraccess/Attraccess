import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { UserIntroductionsSection } from './UserIntroductionsSection';

const state = vi.hoisted(() => ({
  permissions: [] as string[],
  enabled: undefined as boolean | undefined,
  grantResource: vi.fn(),
  grantGroup: vi.fn(),
  revokeResource: vi.fn(),
  revokeGroup: vi.fn(),
}));

const introductions = [
  {
    id: 1,
    resource: { id: 11, name: 'Laser' },
    resourceGroup: null,
    isGranted: false,
    isRetrainingDue: false,
    changedAt: '2030-01-01T00:00:00Z',
    comment: 'Missed the safety part',
  },
  {
    id: 2,
    resource: null,
    resourceGroup: {
      id: 21,
      name: 'Wood',
      resources: [
        { id: 12, name: 'Drill' },
        { id: 13, name: 'Saw' },
      ],
    },
    isGranted: true,
    isRetrainingDue: false,
    changedAt: '2030-01-02T00:00:00Z',
    comment: null,
  },
  {
    id: 3,
    resource: { id: 14, name: 'Lathe' },
    resourceGroup: null,
    isGranted: true,
    isRetrainingDue: true,
    changedAt: '2029-01-02T00:00:00Z',
    comment: null,
  },
  {
    id: 4,
    resource: { id: 15, name: 'Mill' },
    resourceGroup: null,
    isGranted: true,
    isRetrainingDue: false,
    changedAt: '2029-01-02T00:00:00Z',
    comment: null,
  },
];

vi.mock('@attraccess/react-query-client', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useUserIntroductionsGetMany: (_options: unknown, _key: unknown, { enabled }: { enabled: boolean }) => {
    state.enabled = enabled;
    return { data: enabled ? introductions : undefined, isLoading: false };
  },
  useResourceGroupsGetMany: () => ({
    data: [
      { id: 21, name: 'Wood' },
      { id: 22, name: 'Metal' },
    ],
  }),
  useGetAllResources: () => ({
    data: {
      data: [
        { id: 12, name: 'Drill' },
        { id: 13, name: 'Saw' },
        { id: 14, name: 'Lathe' },
        { id: 15, name: 'Mill' },
      ],
    },
  }),
  useResourceIntroductionsGrant: () => ({ mutateAsync: state.grantResource }),
  useResourceGroupIntroductionsGrant: () => ({ mutateAsync: state.grantGroup }),
  useResourceIntroductionsRevoke: () => ({ mutateAsync: state.revokeResource }),
  useResourceGroupIntroductionsRevoke: () => ({ mutateAsync: state.revokeGroup }),
}));
vi.mock('../../../../../hooks/useAuth', () => ({
  useAuth: () => ({ hasPermission: (permission: string) => state.permissions.includes(permission) }),
}));
vi.mock('../../../../../components/toastProvider', () => ({
  useToastMessage: () => ({ success: vi.fn(), error: vi.fn() }),
}));

function show() {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <UserIntroductionsSection userId={7} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  state.permissions = ['resources.access.manage'];
});
afterEach(cleanup);

const openMenu = async (name: string, action: string) => {
  fireEvent.click(within(screen.getByRole('row', { name: new RegExp(name) })).getByRole('button'));
  return screen.findByRole('menuitem', { name: action });
};

it('is hidden, and asks the API nothing, without a permission to read access lists', () => {
  state.permissions = ['users.read'];
  const { container } = show();
  expect(container.innerHTML).toBe('');
  expect(state.enabled).toBe(false);
});

it('lists single resources and groups with the resources they cover', () => {
  show();
  expect(within(screen.getByRole('row', { name: /Laser/ })).getByText('Missed the safety part')).toBeTruthy();
  expect(within(screen.getByRole('row', { name: /Wood/ })).getByText('Covers: Drill, Saw')).toBeTruthy();
});

it('only shows the history to someone who may not manage access', async () => {
  state.permissions = ['resources.update'];
  show();
  expect(screen.queryByRole('button', { name: 'Grant introductions' })).toBeNull();
  await openMenu('Wood', 'View history');
  expect(screen.getAllByRole('menuitem')).toHaveLength(1);
});

it('marks due retraining and offers to grant again', async () => {
  show();
  expect(within(screen.getByRole('row', { name: /Lathe/ })).getByText('Retraining due')).toBeTruthy();
  expect(within(screen.getByRole('row', { name: /Mill/ })).queryByText('Retraining due')).toBeNull();
  await openMenu('Lathe', 'Re-grant introduction');
  expect(screen.getByRole('menuitem', { name: 'Revoke introduction' })).toBeTruthy();
});

it('revokes a group introduction with the comment', async () => {
  show();
  fireEvent.click(await openMenu('Wood', 'Revoke introduction'));
  const dialog = await screen.findByRole('alertdialog');
  fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: 'Left the workshop' } });
  fireEvent.click(document.querySelector('[data-cy="user-introduction-revoke-confirm"]') as Element);
  await waitFor(() =>
    expect(state.revokeGroup).toHaveBeenCalledWith({
      path: { groupId: 21, userId: 7 },
      body: { comment: 'Left the workshop' },
    }),
  );
  expect(state.revokeResource).not.toHaveBeenCalled();
});

it('grants groups and single resources together, and keeps only what failed for another try', async () => {
  state.grantResource.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('offline'));
  show();
  fireEvent.click(screen.getByRole('button', { name: 'Grant introductions' }));
  const introduced = await screen.findByRole('option', { name: /Wood/ });
  expect(introduced.getAttribute('aria-disabled')).toBe('true');
  fireEvent.click(screen.getByRole('option', { name: /Metal/ }));
  // Granting a current introduction again would only restart its retraining period. Where it is due, that is the point.
  expect(screen.getByRole('option', { name: /Mill/ }).getAttribute('aria-disabled')).toBe('true');
  expect(screen.getByRole('option', { name: /Lathe/ }).getAttribute('aria-disabled')).not.toBe('true');
  fireEvent.click(screen.getByRole('option', { name: /Drill/ }));
  fireEvent.click(screen.getByRole('option', { name: /Saw/ }));
  const submit = () => fireEvent.click(document.querySelector('[data-cy="grant-introductions-submit"]') as Element);
  submit();

  await waitFor(() => expect(state.grantResource).toHaveBeenCalledTimes(2));
  expect(state.grantGroup).toHaveBeenCalledWith({ path: { groupId: 22, userId: 7 }, body: { comment: undefined } });
  await waitFor(() =>
    expect(document.querySelector('[data-cy="grant-introductions-submit"]')?.getAttribute('data-pending')).toBeNull(),
  );

  submit();
  await waitFor(() => expect(state.grantResource).toHaveBeenCalledTimes(3));
  expect(state.grantResource).toHaveBeenLastCalledWith({
    path: { resourceId: 13, userId: 7 },
    body: { comment: undefined },
  });
  expect(state.grantGroup).toHaveBeenCalledTimes(1);
  await waitFor(() => expect(screen.queryByRole('option', { name: /Metal/ })).toBeNull());
});
