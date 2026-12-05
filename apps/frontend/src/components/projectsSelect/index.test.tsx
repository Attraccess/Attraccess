import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ProjectsSelect } from './index';

interface Project {
  id: number;
  name: string;
}

const state = vi.hoisted(() => ({
  projects: [] as Array<{ id: number; name: string }>,
  failList: false,
  failPage: 0,
  /** A project that also shows up again on the second page, as offset paging can do. */
  repeatOnPageTwo: undefined as { id: number; name: string } | undefined,
  findMany: vi.fn(),
  findOne: vi.fn(),
  loadMore: [] as Array<() => void>,
}));

/** A server like `GET /projects`: name search, sorted by name, offset pages with `nextPage`. */
function serveProjects(query: { page: number; limit: number; search?: string; includeArchived?: boolean }) {
  if (state.failList || query.page === state.failPage) throw new Error('offline');
  const matching = state.projects.filter(
    (project) => !query.search || project.name.toLowerCase().includes(query.search.toLowerCase()),
  );
  const start = (query.page - 1) * query.limit;
  const data = matching.slice(start, start + query.limit);
  if (query.page === 2 && state.repeatOnPageTwo) data.unshift(state.repeatOnPageTwo);
  const hasMore = start + query.limit < matching.length;
  return {
    data,
    total: matching.length,
    page: query.page,
    limit: query.limit,
    nextPage: hasMore ? query.page + 1 : null,
  };
}

vi.mock('@attraccess/react-query-client', async () => {
  const { useInfiniteQuery, useQuery } = await import('@tanstack/react-query');
  return {
    useFindManyProjectsInfinite: (
      clientOptions: { query: { limit: number; search?: string; includeArchived?: boolean } },
      _queryKey: unknown,
      options: { enabled?: boolean },
    ) =>
      useInfiniteQuery({
        queryKey: ['projects', clientOptions],
        queryFn: async ({ pageParam }) => {
          const query = { ...clientOptions.query, page: pageParam };
          state.findMany(query);
          return serveProjects(query);
        },
        initialPageParam: 1,
        getNextPageParam: (page: { nextPage: number | null }) => page.nextPage ?? undefined,
        ...options,
      }),
    useFindOneProject: (
      clientOptions: { path: { id: number } },
      _queryKey: unknown,
      options: { enabled?: boolean; retry?: boolean },
    ) =>
      useQuery({
        queryKey: ['project', clientOptions.path.id],
        queryFn: async () => state.findOne(clientOptions.path.id) as Project,
        ...options,
      }),
  };
});

/** Lets the tests say when the end of the list scrolls into view. */
class FakeIntersectionObserver {
  constructor(private readonly callback: IntersectionObserverCallback) {}
  observe() {
    state.loadMore.push(() =>
      this.callback([{ isIntersecting: true } as IntersectionObserverEntry], this as unknown as IntersectionObserver),
    );
  }
  unobserve() {
    return undefined;
  }
  disconnect() {
    return undefined;
  }
  takeRecords() {
    return [];
  }
}

const numbered = (count: number) =>
  Array.from({ length: count }, (_, index) => ({
    id: index + 1,
    name: `Project ${String(index + 1).padStart(2, '0')}`,
  }));

let queryClient: QueryClient;
const mount = (ui: ReactElement) => {
  const view = render(<QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>);
  return {
    ...view,
    rerender: (next: ReactElement) =>
      view.rerender(<QueryClientProvider client={queryClient}>{next}</QueryClientProvider>),
  };
};
const trigger = (name: RegExp) => screen.getByRole('button', { name });
const openPicker = (name: RegExp) => fireEvent.click(trigger(name));

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('IntersectionObserver', FakeIntersectionObserver);
  state.loadMore = [];
  state.failList = false;
  state.failPage = 0;
  state.repeatOnPageTwo = undefined;
  state.projects = [
    { id: 8, name: 'Research' },
    { id: 7, name: 'Workshop' },
  ];
  state.findOne.mockImplementation((id: number) => {
    const project = state.projects.find((candidate) => candidate.id === id);
    if (!project) throw new Error('Forbidden');
    return project;
  });
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('shows the selected project and emits numeric selections while preserving archive query options', async () => {
  const change = vi.fn();
  const legacyChange = vi.fn();
  mount(<ProjectsSelect value={7} onValueChange={change} onChange={legacyChange} includeArchived label="Project" />);
  expect(await screen.findByRole('button', { name: /Workshop/ })).toBeTruthy();
  openPicker(/Workshop/);
  fireEvent.click(await screen.findByRole('option', { name: 'Research' }));
  expect(change).toHaveBeenCalledWith(8, { id: 8, name: 'Research' });
  expect(legacyChange).not.toHaveBeenCalled();
  expect(state.findMany).toHaveBeenCalledWith({ limit: 50, search: undefined, includeArchived: true, page: 1 });
});

it('supports clearing assignment through the legacy change callback', async () => {
  const change = vi.fn();
  mount(
    <ProjectsSelect
      value={7}
      selectedProject={{ id: 7, name: 'Workshop' }}
      onChange={change}
      includeUnassignedOption
      unassignedLabel="No project"
    />,
  );
  openPicker(/Workshop/);
  fireEvent.click(await screen.findByRole('option', { name: 'No project' }));
  expect(change).toHaveBeenCalledWith(undefined);
});

it('renders the placeholder before projects arrive and supports an optional change handler', async () => {
  mount(<ProjectsSelect value={undefined} placeholder="Choose project" includeUnassignedOption />);
  openPicker(/Choose project/);
  fireEvent.click(await screen.findByRole('option', { name: 'Unassigned' }));
  expect(screen.queryByRole('option')).toBeNull();
});

it('shows a chosen "unassigned" as the selected option, unlike nothing chosen yet', () => {
  const view = mount(
    <ProjectsSelect
      value={undefined}
      placeholder="Choose project"
      includeUnassignedOption
      unassignedLabel="No project"
    />,
  );
  expect(trigger(/Choose project/)).toBeTruthy();
  view.rerender(
    <ProjectsSelect value={null} placeholder="Choose project" includeUnassignedOption unassignedLabel="No project" />,
  );
  expect(trigger(/No project/)).toBeTruthy();
});

it('locks the select while disabled', () => {
  mount(<ProjectsSelect value={7} selectedProject={{ id: 7, name: 'Workshop' }} isDisabled label="Project" />);
  expect(trigger(/Workshop/).hasAttribute('disabled')).toBe(true);
});

it('is named by its visible label alone, once', async () => {
  mount(<ProjectsSelect value={7} selectedProject={{ id: 7, name: 'Workshop' }} label="New project" />);
  expect(screen.getByRole('button', { name: /^Workshop New project$|^New project Workshop$/ })).toBeTruthy();
  openPicker(/Workshop/);
  expect(await screen.findByRole('listbox', { name: 'Suggestions New project' })).toBeTruthy();
});

it.each([
  [8, 'Research'],
  [null, 'No project'],
])('lists a disabled project (%j) without letting it be picked', async (disabled, name) => {
  const change = vi.fn();
  mount(
    <ProjectsSelect
      value={undefined}
      placeholder="Choose project"
      onChange={change}
      includeUnassignedOption
      unassignedLabel="No project"
      disabledKeys={[disabled]}
    />,
  );
  openPicker(/Choose project/);
  const option = await screen.findByRole('option', { name });
  expect(option.getAttribute('aria-disabled')).toBe('true');
  fireEvent.click(option);
  expect(change).not.toHaveBeenCalled();
});

it('asks for nothing while closed', () => {
  mount(<ProjectsSelect value={7} selectedProject={{ id: 7, name: 'Workshop' }} placeholder="Choose project" />);
  expect(trigger(/Workshop/)).toBeTruthy();
  expect(state.findMany).not.toHaveBeenCalled();
  expect(state.findOne).not.toHaveBeenCalled();
});

describe('with more projects than one page holds', () => {
  beforeEach(() => {
    state.projects = numbered(60);
  });

  it('loads the next page at the end of the list, and its projects can be picked', async () => {
    const change = vi.fn();
    mount(<ProjectsSelect value={undefined} placeholder="Choose project" onChange={change} />);
    openPicker(/Choose project/);
    expect(await screen.findByRole('option', { name: 'Project 50' })).toBeTruthy();
    expect(screen.queryByRole('option', { name: 'Project 57' })).toBeNull();

    act(() => state.loadMore.at(-1)?.());

    fireEvent.click(await screen.findByRole('option', { name: 'Project 57' }));
    expect(state.findMany).toHaveBeenCalledWith({ limit: 50, search: undefined, includeArchived: undefined, page: 2 });
    expect(change).toHaveBeenCalledWith(57, { id: 57, name: 'Project 57' });
  });

  it('stops loading more after a page fails, until asked to try again', async () => {
    mount(<ProjectsSelect value={undefined} placeholder="Choose project" />);
    openPicker(/Choose project/);
    expect(await screen.findByRole('option', { name: 'Project 50' })).toBeTruthy();

    state.failPage = 2;
    act(() => state.loadMore.at(-1)?.());
    expect(await screen.findByText('The projects could not be loaded.')).toBeTruthy();
    // The end of the list is still in view; it must not ask for the failed page again on its own.
    act(() => state.loadMore.at(-1)?.());
    await act(async () => undefined);
    const pageTwoRequests = () => state.findMany.mock.calls.filter(([query]) => query.page === 2).length;
    expect(pageTwoRequests()).toBe(1);
    expect(screen.queryByText('Loading more projects…')).toBeNull();
    expect(screen.getByRole('option', { name: 'Project 50' })).toBeTruthy();

    state.failPage = 0;
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    // "Try again" asks for the failed page itself, without reloading the pages before it.
    expect(await screen.findByRole('option', { name: 'Project 57' })).toBeTruthy();
    expect(screen.queryByText('The projects could not be loaded.')).toBeNull();
    expect(state.findMany.mock.calls.filter(([query]) => query.page === 1)).toHaveLength(1);
  });

  it('searches on the server and picks a found project, whose name stays after the search is cleared', async () => {
    const change = vi.fn();
    const view = mount(<ProjectsSelect value={undefined} placeholder="Choose project" onChange={change} />);
    openPicker(/Choose project/);
    await screen.findByRole('option', { name: 'Project 01' });

    fireEvent.change(screen.getByRole('searchbox'), { target: { value: '  project 57 ' } });

    const found = await screen.findByRole('option', { name: 'Project 57' }, { timeout: 3000 });
    expect(screen.queryByRole('option', { name: 'Project 01' })).toBeNull();
    expect(state.findMany).toHaveBeenCalledWith({
      limit: 50,
      search: 'project 57',
      includeArchived: undefined,
      page: 1,
    });
    fireEvent.click(found);
    expect(change).toHaveBeenCalledWith(57, { id: 57, name: 'Project 57' });

    view.rerender(<ProjectsSelect value={57} placeholder="Choose project" onChange={change} />);
    expect(trigger(/Project 57/)).toBeTruthy();
    expect(state.findOne).not.toHaveBeenCalled();
  });

  it('says so when no project matches the search', async () => {
    mount(<ProjectsSelect value={undefined} placeholder="Choose project" includeUnassignedOption />);
    openPicker(/Choose project/);
    expect(await screen.findByRole('option', { name: 'Unassigned' })).toBeTruthy();

    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'nothing like it' } });
    // Until the server has answered, the list does not claim that nothing matches.
    expect(screen.queryByText('No projects found')).toBeNull();
    expect(screen.getByText('Loading projects…')).toBeTruthy();

    expect(await screen.findByText('No projects found', undefined, { timeout: 3000 })).toBeTruthy();
    expect(state.findMany).toHaveBeenCalledWith(expect.objectContaining({ search: 'nothing like it' }));
    expect(screen.queryByRole('option', { name: 'Unassigned' })).toBeNull();
  });

  it('lists a project that a later page repeats only once', async () => {
    state.repeatOnPageTwo = { id: 50, name: 'Project 50' };
    mount(<ProjectsSelect value={undefined} placeholder="Choose project" />);
    openPicker(/Choose project/);
    await screen.findByRole('option', { name: 'Project 50' });
    act(() => state.loadMore.at(-1)?.());
    await screen.findByRole('option', { name: 'Project 57' });
    expect(screen.getAllByRole('option', { name: 'Project 50' })).toHaveLength(1);
  });

  it('keeps Enter on a matching project while the search request is still on its way', async () => {
    const change = vi.fn();
    mount(<ProjectsSelect value={undefined} placeholder="Choose project" onChange={change} includeUnassignedOption />);
    openPicker(/Choose project/);
    await screen.findByRole('option', { name: 'Project 01' });

    const searchbox = screen.getByRole('searchbox');
    fireEvent.change(searchbox, { target: { value: 'project 02' } });
    fireEvent.keyDown(searchbox, { key: 'Enter' });

    expect(change).toHaveBeenCalledWith(2, { id: 2, name: 'Project 02' });
  });

  it('offers "unassigned" first, hides it while searching and starts afresh when reopened', async () => {
    mount(
      <ProjectsSelect value={undefined} placeholder="Choose project" includeUnassignedOption unassignedLabel="None" />,
    );
    openPicker(/Choose project/);
    await screen.findByRole('option', { name: 'Project 01' });
    expect(screen.getAllByRole('option')[0].textContent).toBe('None');

    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'project 57' } });
    await screen.findByRole('option', { name: 'Project 57' }, { timeout: 3000 });
    expect(screen.queryByRole('option', { name: 'None' })).toBeNull();

    fireEvent.keyDown(screen.getByRole('searchbox'), { key: 'Escape' });
    fireEvent.keyDown(screen.getByRole('searchbox'), { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('searchbox')).toBeNull());
    state.findMany.mockClear();

    openPicker(/Choose project/);
    expect((await screen.findByRole('searchbox')).getAttribute('value') ?? '').toBe('');
    expect((await screen.findAllByRole('option'))[0].textContent).toBe('None');
    expect(screen.getByRole('option', { name: 'Project 01' })).toBeTruthy();
    expect(state.findMany.mock.calls.some(([query]) => query.search !== undefined)).toBe(false);
  });

  it('names a selected project beyond the first page from the name the caller knows', () => {
    mount(<ProjectsSelect value={57} selectedProject={{ id: 57, name: 'Known 57' }} placeholder="Choose project" />);
    expect(trigger(/Known 57/)).toBeTruthy();
    expect(state.findOne).not.toHaveBeenCalled();
  });

  it('asks the server for the name of a selected project it does not know otherwise', async () => {
    // The caller knows another project; its name does not belong to the selected one.
    mount(<ProjectsSelect value={57} selectedProject={{ id: 3, name: 'Project 03' }} placeholder="Choose project" />);
    expect(await screen.findByRole('button', { name: /Project 57/ })).toBeTruthy();
    expect(state.findOne).toHaveBeenCalledWith(57);
  });

  it('falls back to the placeholder, quietly, when the selected project cannot be read', async () => {
    mount(<ProjectsSelect value={99} placeholder="Choose project" />);
    await waitFor(() => expect(queryClient.getQueryState(['project', 99])?.status).toBe('error'));
    expect(trigger(/Choose project/)).toBeTruthy();
    expect(screen.queryByText('99')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByText('The projects could not be loaded.')).toBeNull();
  });

  it('prefers the name the caller knows over a stale one from the loaded pages', async () => {
    const { rerender } = mount(<ProjectsSelect value={2} placeholder="Choose project" />);
    fireEvent.click(await screen.findByRole('button', { name: /Project 02/ }));
    await screen.findByRole('option', { name: 'Project 01' });
    fireEvent.keyDown(screen.getByRole('searchbox'), { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('searchbox')).toBeNull());

    rerender(<ProjectsSelect value={2} selectedProject={{ id: 2, name: 'Renamed 02' }} placeholder="Choose project" />);
    expect(trigger(/Renamed 02/)).toBeTruthy();
  });

  it('does not pick "unassigned" with Enter once a search is typed, even before the request is sent', async () => {
    const change = vi.fn();
    mount(
      <ProjectsSelect
        value={undefined}
        placeholder="Choose project"
        onChange={change}
        includeUnassignedOption
        unassignedLabel="No project"
      />,
    );
    openPicker(/Choose project/);
    await screen.findByRole('option', { name: 'Project 01' });

    const searchbox = screen.getByRole('searchbox');
    fireEvent.change(searchbox, { target: { value: 'no pro' } });
    expect(screen.queryByRole('option', { name: 'No project' })).toBeNull();
    fireEvent.keyDown(searchbox, { key: 'Enter' });

    expect(change).not.toHaveBeenCalled();
  });
});

it('offers to load the projects again when they could not be loaded', async () => {
  state.failList = true;
  mount(<ProjectsSelect value={undefined} placeholder="Choose project" />);
  openPicker(/Choose project/);
  expect(await screen.findByText('The projects could not be loaded.')).toBeTruthy();
  // The notice sits outside the list, which holds no blank option for it.
  expect(screen.queryAllByRole('option')).toHaveLength(0);

  state.failList = false;
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));

  expect(await screen.findByRole('option', { name: 'Research' })).toBeTruthy();
});
