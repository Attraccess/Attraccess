import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { HeroUIRouter } from '../../test-utils/HeroUIRouter';
import { ProjectsListPage } from './index';
import { useDateTimePreferences, useTranslationState } from '@attraccess/plugins-frontend-ui';
import { UpsertProjectModal } from './upsertModal';
type ListedProject = {
  id: number;
  name: string;
  description: string | null;
  createdAt: string;
  archivedAt?: string | null;
  logo?: string | null;
  owner?: { username: string; firstName?: string; lastName?: string };
};
type MutationOptions = {
  onSuccess: (value: unknown) => void;
  onError: (error: unknown) => void;
  onSettled?: () => void;
};
const state = vi.hoisted(() => ({
  translate: (key: string) => key,
  projects: undefined as undefined | { data: ListedProject[]; total: number },
  existing: undefined as undefined | { id: number; name: string; description: string; logo?: string },
  invitations: [] as {
    id: number;
    project?: { name: string };
    inviter?: { username: string };
    requestedRole: string;
    createdAt: string;
  }[],
  loading: false,
  failed: false,
  invitationsLoading: false,
  list: vi.fn(),
  accept: vi.fn(),
  decline: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
  invalidate: vi.fn(),
  options: {} as Record<string, MutationOptions>,
}));
vi.mock('@attraccess/react-query-client', () => ({
  useFindManyProjectsKey: 'projects',
  UseListMyProjectInvitationsKeyFn: () => ['invitations'],
  UseFindOneProjectKeyFn: ({ path: { id } }: { path: { id: number } }) => ['project', id],
  useFindManyProjects: (...args: unknown[]) => {
    state.list(...args);
    return { data: state.projects, isLoading: state.loading, isError: state.failed, isPlaceholderData: false };
  },
  useFindOneProject: () => ({ data: state.existing }),
  useListMyProjectInvitations: () => ({
    data: state.invitations,
    isLoading: state.invitationsLoading,
  }),
  useAcceptProjectInvitation: (_mutationKey: unknown, o: MutationOptions) => {
    state.options.accept = o;
    return { mutateAsync: state.accept };
  },
  useDeclineProjectInvitation: (_mutationKey: unknown, o: MutationOptions) => {
    state.options.decline = o;
    return { mutateAsync: state.decline };
  },
  useCreateProject: (_mutationKey: unknown, o: MutationOptions) => {
    state.options.create = o;
    return { mutate: state.create };
  },
  useUpdateProject: (_mutationKey: unknown, o: MutationOptions) => {
    state.options.update = o;
    return { mutate: state.update };
  },
}));
vi.mock('@attraccess/plugins-frontend-ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@attraccess/plugins-frontend-ui')>()),
  useTranslations: () => ({ t: state.translate, tExists: () => true }),
}));
vi.mock('@tanstack/react-query', () => ({
  keepPreviousData: 'keep-previous-data',
  useQueryClient: () => ({ invalidateQueries: state.invalidate }),
}));
vi.mock('../../components/toastProvider', () => ({
  useToastMessage: () => ({ success: state.success, apiError: state.error, error: state.error }),
}));
vi.mock('../../api', () => ({ filenameToUrl: (name: string) => (name ? '/assets/' + name : '') }));
beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(state, {
    projects: undefined,
    existing: undefined,
    invitations: [],
    loading: false,
    failed: false,
    invitationsLoading: false,
  });
  state.accept.mockResolvedValue(undefined);
  state.decline.mockResolvedValue(undefined);
});
afterEach(() => {
  cleanup();
  useDateTimePreferences.setState({ dateTimeLocale: null });
  useTranslationState.setState({ language: 'en' });
});
function Location() {
  const location = useLocation();
  return <output data-testid="location">{location.pathname + location.search}</output>;
}
function show(path = '/projects') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <HeroUIRouter>
        <Location />
        <ProjectsListPage />
      </HeroUIRouter>
    </MemoryRouter>,
  );
}
const project = (id: number, extra: Partial<ListedProject> = {}): ListedProject => ({
  id,
  name: `Project ${id}`,
  description: null,
  createdAt: '2026-01-02T10:00:00Z',
  owner: { username: 'ada' },
  ...extra,
});
const listCall = (query: Record<string, unknown>) => [
  { query: { page: 1, limit: 25, includeArchived: false, sortBy: 'name', sortDirection: 'asc', ...query } },
  undefined,
  { placeholderData: 'keep-previous-data' },
];
const location = () => screen.getByTestId('location').textContent;

it('lists projects in a table with logo, archived chip, description, owner and creation date', () => {
  state.projects = {
    data: [
      project(1, { name: 'Restoration', description: 'Repair a lathe', archivedAt: '2026-01-01', logo: 'lathe.png' }),
      project(2, { name: 'Robot', owner: { username: 'bob', firstName: 'Bob', lastName: 'Builder' } }),
    ],
    total: 2,
  };
  show();
  const table = screen.getByRole('grid', { name: 'table.label' });
  const restoration = within(table).getByText('Restoration').closest('tr') as HTMLElement;
  expect(within(restoration).getByText('filters.archivedBadge')).toBeInTheDocument();
  expect(within(restoration).getByText('Repair a lathe')).toBeInTheDocument();
  expect(within(restoration).getByText('ada')).toBeInTheDocument();
  expect(
    within(restoration).getByText(
      new Intl.DateTimeFormat('en-US', { day: '2-digit', month: '2-digit', year: 'numeric' }).format(
        new Date('2026-01-02T10:00:00Z'),
      ),
    ),
  ).toBeInTheDocument();
  const robot = within(table).getByText('Robot').closest('tr') as HTMLElement;
  expect(within(robot).queryByText('filters.archivedBadge')).toBeNull();
  expect(within(robot).getByText('—')).toBeInTheDocument();
  expect(within(robot).getByText('Bob Builder')).toBeInTheDocument();
  expect(state.list).toHaveBeenLastCalledWith(...listCall({}));
});

it('pages through more projects than fit on one page', async () => {
  state.projects = { data: Array.from({ length: 25 }, (_, index) => project(index + 1)), total: 30 };
  show();
  await userEvent.click(screen.getByRole('button', { name: 'Next' }));
  expect(location()).toBe('/projects?page=2');
  expect(state.list).toHaveBeenLastCalledWith(...listCall({ page: 2 }));
});

it('searches by name on the server and goes back to page 1', async () => {
  state.projects = { data: [project(1)], total: 1 };
  show('/projects?page=3');
  expect(state.list).toHaveBeenLastCalledWith(...listCall({ page: 3 }));
  await userEvent.type(screen.getByPlaceholderText('table.searchPlaceholder'), ' Laser ');
  expect(location()).toBe('/projects?q=+Laser+');
  await waitFor(() => expect(state.list).toHaveBeenLastCalledWith(...listCall({ search: 'Laser' })));
});

it('sorts by the column in the URL and writes a changed sort back to it', async () => {
  state.projects = { data: [project(1)], total: 1 };
  show('/projects?sort=createdAt:desc&page=2');
  expect(state.list).toHaveBeenLastCalledWith(...listCall({ page: 2, sortBy: 'createdAt', sortDirection: 'desc' }));
  await userEvent.click(screen.getByRole('columnheader', { name: /table\.columns\.name/ }));
  expect(location()).toBe('/projects');
  expect(state.list).toHaveBeenLastCalledWith(...listCall({}));
  await userEvent.click(screen.getByRole('columnheader', { name: /table\.columns\.name/ }));
  expect(location()).toBe('/projects?sort=name%3Adesc');
  expect(state.list).toHaveBeenLastCalledWith(...listCall({ sortDirection: 'desc' }));
});

it('sorts by creation date from its header, but not by description or owner', async () => {
  state.projects = { data: [project(1)], total: 1 };
  show();
  await userEvent.click(screen.getByRole('columnheader', { name: /table\.columns\.description/ }));
  await userEvent.click(screen.getByRole('columnheader', { name: /table\.columns\.owner/ }));
  expect(location()).toBe('/projects');
  await userEvent.click(screen.getByRole('columnheader', { name: /table\.columns\.createdAt/ }));
  expect(location()).toBe('/projects?sort=createdAt%3Aasc');
  expect(state.list).toHaveBeenLastCalledWith(...listCall({ sortBy: 'createdAt' }));
});

const showArchived = async () => {
  await userEvent.click(screen.getByRole('button', { name: /filters\.archived\.label$/ }));
  await userEvent.click(await screen.findByRole('option', { name: 'filters.archived.show' }));
};

it('shows archived projects on request, keeps that in the URL and goes back to page 1', async () => {
  state.projects = { data: [project(1)], total: 1 };
  show('/projects?page=2&q=lab');
  await showArchived();
  expect(location()).toBe('/projects?q=lab&archived=show');
  expect(state.list).toHaveBeenLastCalledWith(...listCall({ includeArchived: true, search: 'lab' }));
});

it('restores the archived filter from the URL', () => {
  state.projects = { data: [project(1)], total: 1 };
  show('/projects?archived=show');
  expect(state.list).toHaveBeenLastCalledWith(...listCall({ includeArchived: true }));
});

it('opens a project from its row by mouse and by keyboard', async () => {
  state.projects = { data: [project(4, { name: 'Lathe' }), project(5, { name: 'Laser' })], total: 2 };
  const { unmount } = show();
  await userEvent.click(screen.getByText('Lathe'));
  expect(location()).toBe('/projects/4');
  unmount();

  show();
  const row = screen.getByText('Laser').closest('tr') as HTMLElement;
  expect(row).toHaveAttribute('data-cy', 'projects-table-row-5');
  act(() => row.focus());
  await userEvent.keyboard('{Enter}');
  expect(location()).toBe('/projects/5');
});

it('tells an empty list, a search without matches and a failed load apart', async () => {
  state.projects = { data: [], total: 0 };
  const { unmount } = show();
  expect(screen.getByText('table.emptyActive')).toBeInTheDocument();
  // Showing archived projects widens the list, so an empty result is still "no projects", not "no match".
  await showArchived();
  expect(screen.getByText('table.empty')).toBeInTheDocument();
  unmount();

  show('/projects?q=nothing');
  expect(screen.queryByText('table.emptyActive')).toBeNull();
  expect(document.querySelector('[data-cy="projects-table-no-match"]')).toBeInTheDocument();
  cleanup();

  state.projects = undefined;
  state.failed = true;
  show();
  expect(screen.getByText('table.loadError')).toBeInTheDocument();
});

it('highlights a linked invitation, accepts it and refreshes both lists', async () => {
  state.invitations = [
    {
      id: 7,
      project: { name: 'Invited project' },
      inviter: { username: 'Ada' },
      requestedRole: 'member',
      createdAt: '2026-01-01',
    },
  ];
  show('/projects?invitationId=7&keep=yes');
  expect(location()).toBe('/projects?keep=yes');
  fireEvent.click(screen.getByRole('button', { name: 'invitations.actions.accept' }));
  expect(state.accept).toHaveBeenCalledWith({ path: { invitationId: 7 } });
  act(() => {
    state.options.accept.onSuccess({});
    state.options.accept.onSettled?.();
  });
  await waitFor(() => expect(state.invalidate).toHaveBeenCalledWith({ queryKey: ['projects'] }));
  expect(state.invalidate).toHaveBeenCalledWith({ queryKey: ['invitations'] });
  expect(state.success).toHaveBeenCalledWith({ title: 'invitations.success.accept' });
});
it('declines an invitation only after confirming, and reports API failures without dropping it', async () => {
  state.invitations = [{ id: 9, project: { name: 'Shared bench' }, requestedRole: 'member', createdAt: '2026-01-01' }];
  show('/projects?invitationId=invalid');
  await userEvent.click(screen.getByRole('button', { name: 'invitations.actions.decline' }));
  const dialog = await screen.findByRole('alertdialog', { name: 'invitations.declineConfirm.title' });
  expect(dialog).toHaveTextContent('invitations.declineConfirm.message');
  expect(state.decline).not.toHaveBeenCalled();
  await userEvent.click(within(dialog).getByRole('button', { name: 'invitations.actions.decline' }));
  expect(state.decline).toHaveBeenCalledWith({ path: { invitationId: 9 } });
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  const error = new Error('Denied');
  act(() => {
    state.options.decline.onError(error);
    state.options.decline.onSettled?.();
  });
  expect(state.error).toHaveBeenCalledWith(expect.objectContaining({ error, baseTranslationKey: 'api' }));
  act(() => state.options.decline.onSuccess({}));
  expect(state.success).toHaveBeenCalledWith({ title: 'invitations.success.decline' });
});
it('keeps an invitation when the decline confirmation is dismissed', async () => {
  state.invitations = [{ id: 9, project: { name: 'Shared bench' }, requestedRole: 'member', createdAt: '2026-01-01' }];
  show();
  await userEvent.click(screen.getByRole('button', { name: 'invitations.actions.decline' }));
  const dialog = await screen.findByRole('alertdialog', { name: 'invitations.declineConfirm.title' });
  await userEvent.click(within(dialog).getByRole('button', { name: 'invitations.declineConfirm.keep' }));
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  expect(state.decline).not.toHaveBeenCalled();
});
it('opens project creation and submits the form before refreshing cached details', async () => {
  show();
  fireEvent.click(screen.getByRole('button', { name: 'actions.create' }));
  fireEvent.change(await screen.findByRole('textbox', { name: 'inputs.name.label' }), {
    target: { value: 'New project' },
  });
  fireEvent.change(screen.getByRole('textbox', { name: 'inputs.description.label' }), {
    target: { value: 'Description' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'actions.create.label' }));
  expect(state.create).toHaveBeenCalledWith({
    body: { name: 'New project', description: 'Description', logo: undefined },
  });
  act(() => state.options.create.onSuccess({ id: 8, name: 'New project' }));
  expect(state.invalidate).toHaveBeenCalledWith({ queryKey: ['project', 8] });
  expect(state.success).toHaveBeenCalledWith(expect.objectContaining({ title: 'actions.create.success.title' }));
});
it('starts a reopened create drawer empty, not with text typed before it was closed', async () => {
  render(
    <MemoryRouter>
      <UpsertProjectModal>{(open) => <button onClick={open}>New project</button>}</UpsertProjectModal>
    </MemoryRouter>,
  );
  fireEvent.click(screen.getByText('New project'));
  fireEvent.change(await screen.findByRole('textbox', { name: 'inputs.name.label' }), {
    target: { value: 'Abandoned' },
  });
  fireEvent.change(screen.getByRole('textbox', { name: 'inputs.description.label' }), {
    target: { value: 'Abandoned too' },
  });
  fireEvent.keyDown(screen.getByRole('textbox', { name: 'inputs.name.label' }), { key: 'Escape' });
  await waitFor(() => expect(screen.queryByRole('textbox', { name: 'inputs.name.label' })).toBeNull());
  fireEvent.click(screen.getByText('New project'));
  expect(await screen.findByRole('textbox', { name: 'inputs.name.label' })).toHaveValue('');
  expect(screen.getByRole('textbox', { name: 'inputs.description.label' })).toHaveValue('');
});
it('starts a reopened edit drawer from the saved project, logo included', async () => {
  state.existing = { id: 4, name: 'Existing', description: 'Original', logo: 'logo.png' };
  render(
    <MemoryRouter>
      <UpsertProjectModal projectId={4}>{(open) => <button onClick={open}>Edit project</button>}</UpsertProjectModal>
    </MemoryRouter>,
  );
  fireEvent.click(screen.getByText('Edit project'));
  fireEvent.change(await screen.findByRole('textbox', { name: 'inputs.name.label' }), {
    target: { value: 'Changed' },
  });
  fireEvent.click(
    screen
      .getByAltText('previewAlt')
      .closest('div.relative')
      ?.parentElement?.querySelector('button') as HTMLButtonElement,
  );
  expect(screen.queryByAltText('previewAlt')).toBeNull();
  fireEvent.keyDown(screen.getByRole('textbox', { name: 'inputs.name.label' }), { key: 'Escape' });
  await waitFor(() => expect(screen.queryByRole('textbox', { name: 'inputs.name.label' })).toBeNull());
  fireEvent.click(screen.getByText('Edit project'));
  expect(await screen.findByRole('textbox', { name: 'inputs.name.label' })).toHaveValue('Existing');
  expect(screen.getByAltText('previewAlt')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'actions.update.label' }));
  expect(state.update).toHaveBeenCalledWith({
    path: { id: 4 },
    body: { name: 'Existing', description: 'Original', logo: undefined, deleteLogo: false },
  });
});
it('loads existing project fields and explicitly deletes the previous logo', async () => {
  state.existing = { id: 4, name: 'Existing', description: 'Original', logo: 'logo.png' };
  render(
    <MemoryRouter>
      <UpsertProjectModal projectId={4}>{(open) => <button onClick={open}>Edit project</button>}</UpsertProjectModal>
    </MemoryRouter>,
  );
  fireEvent.click(screen.getByText('Edit project'));
  expect(await screen.findByRole('textbox', { name: 'inputs.name.label' })).toHaveValue('Existing');
  fireEvent.click(
    screen
      .getByAltText('previewAlt')
      .closest('div.relative')
      ?.parentElement?.querySelector('button') as HTMLButtonElement,
  );
  fireEvent.click(screen.getByRole('button', { name: 'actions.update.label' }));
  expect(state.update).toHaveBeenCalledWith({
    path: { id: 4 },
    body: { name: 'Existing', description: 'Original', logo: undefined, deleteLogo: true },
  });
  const error = new Error('Denied');
  act(() => state.options.update.onError(error));
  expect(state.error).toHaveBeenCalledWith(expect.objectContaining({ error }));
  act(() => state.options.update.onSuccess({ id: 4, name: 'Existing' }));
  expect(state.success).toHaveBeenCalledWith(expect.objectContaining({ title: 'actions.update.success.title' }));
});

it('updates invitation timestamps immediately when the formatting locale changes', () => {
  const date = new Date('2026-11-23T16:45:37Z');
  const fields = {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  } as const;
  state.invitations = [{ id: 9, requestedRole: 'member', createdAt: date.toISOString() }];
  useDateTimePreferences.setState({ dateTimeLocale: 'en-GB' });
  show();
  expect(screen.getByText(new Intl.DateTimeFormat('en-GB', fields).format(date))).toBeTruthy();
  act(() => useDateTimePreferences.setState({ dateTimeLocale: 'en-US' }));
  expect(screen.getByText(new Intl.DateTimeFormat('en-US', fields).format(date))).toBeTruthy();
});
