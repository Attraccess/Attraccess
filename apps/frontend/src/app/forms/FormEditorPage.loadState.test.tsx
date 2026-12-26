// The form editor against real queries: nothing to save until the form has loaded, and no values carried between forms
// FEATURE: a form that failed to load cannot be overwritten
import { client, UseFormsGetOneKeyFn } from '@attraccess/react-query-client';
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { act } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { FormEditorPage } from './FormEditorPage';

vi.mock('../../components/toastProvider', () => ({
  useToastMessage: () => ({ success: vi.fn(), error: vi.fn(), apiError: vi.fn() }),
}));

// Rendering the editor can take longer than the default second on a busy machine.
configure({ asyncUtilTimeout: 10_000 });

type Reply = number | 'offline' | 'pending';

/** What `GET /api/forms/:id` answers: the stored form unless a test says otherwise. */
const replies = new Map<number, Reply>();
/** What the server changed in a form since it was first stored. */
const changes = new Map<number, object>();
const writes: { method: string; path: string; body?: { name: string; fields: object[] } }[] = [];
let formRequests = 0;
let resourcesFail = false;
let release: () => void = () => undefined;
let releaseDelete: () => void = () => undefined;

const stored = (id: number) => ({
  id,
  name: `Form ${id}`,
  scope: 'global',
  resourceId: null,
  groupId: null,
  isRequiredOnResourceUsageStart: false,
  isRequiredOnResourceUsageTakeOver: false,
  isRequiredOnResourceUsageEnd: false,
  isRequiredOnResourceUsageProjectSwitch: false,
  isRequiredOnResourceUsageProjectReassign: false,
  fields: [{ id: id * 10, name: `Question ${id}`, type: 'text', isRequired: true, options: null, position: 0 }],
  ...changes.get(id),
});

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

async function fakeFetch(input: RequestInfo | URL): Promise<Response> {
  const request = input as Request;
  const path = new URL(request.url).pathname;
  if (request.method !== 'GET') {
    writes.push({ method: request.method, path, body: await request.json().catch(() => undefined) });
    if (request.method === 'DELETE') await new Promise<void>((resolve) => (releaseDelete = resolve));
    return json(stored(1));
  }
  const id = /^\/api\/forms\/(\d+)$/.exec(path)?.[1];
  if (resourcesFail && path.endsWith('/resources')) return json({ message: 'Unavailable' }, 500);
  if (!id) return json(path.endsWith('/resources') ? [] : { data: [], total: 0, page: 1, limit: 20 });
  formRequests += 1;
  const reply = replies.get(Number(id));
  if (reply === 'offline') throw new TypeError('Failed to fetch');
  if (reply === 'pending') await new Promise<void>((resolve) => (release = resolve));
  else if (reply) return json({ message: 'Unavailable' }, reply);
  return json(stored(Number(id)));
}

const originalConfig = client.getConfig();
beforeAll(() => {
  client.setConfig({ baseUrl: 'https://api.test', fetch: fakeFetch as typeof fetch });
  if (!Element.prototype.getAnimations)
    Object.defineProperty(Element.prototype, 'getAnimations', { configurable: true, value: () => [] });
});
afterAll(() => {
  client.setConfig(originalConfig);
});
beforeEach(() => {
  replies.clear();
  changes.clear();
  writes.length = 0;
  formRequests = 0;
  resourcesFail = false;
});
afterEach(() => {
  cleanup();
  onlineManager.setOnline(true);
});

function mount(path: string) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const router = createMemoryRouter(
    [
      { path: '/forms', element: <p>Form list</p> },
      { path: '/forms/:formId', element: <FormEditorPage /> },
    ],
    { initialEntries: [path] },
  );
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { queryClient, go: (to: string) => act(() => router.navigate(to)) };
}

const nameInput = () => screen.queryByRole('textbox', { name: /Form name/ });
const findName = (value: string) => screen.findByDisplayValue(value);
const type = (value: string) => fireEvent.change(nameInput() as HTMLElement, { target: { value } });
const save = () => fireEvent.click(screen.getByRole('button', { name: 'Save form' }));

function expectNoEditor() {
  expect(nameInput()).toBeNull();
  expect(screen.queryByRole('button', { name: 'Save form' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'More actions' })).toBeNull();
  expect(screen.queryByRole('tab')).toBeNull();
}

it.each<{ failure: string; reply: Reply; path: string }>([
  { failure: 'a server error', reply: 500, path: '/forms/1' },
  { failure: 'a refusal', reply: 403, path: '/forms/1' },
  { failure: 'a network failure', reply: 'offline', path: '/forms/1' },
  { failure: 'a server error on the submissions tab', reply: 500, path: '/forms/1?tab=submissions' },
])('shows a load error instead of the editor after $failure', async ({ reply, path }) => {
  replies.set(1, reply);
  mount(path);
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not load the form');
  expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy();
  expect(screen.getByRole('heading', { name: 'Form' })).toBeTruthy();
  expectNoEditor();
  fireEvent.click(screen.getByRole('button', { name: 'Go back' }));
  expect(await screen.findByText('Form list')).toBeTruthy();
  expect(writes).toEqual([]);
});

it('keeps the error while retrying, then shows the stored values as saved', async () => {
  replies.set(1, 500);
  mount('/forms/1');
  const retry = await screen.findByRole('button', { name: 'Retry' });

  replies.set(1, 'pending');
  fireEvent.click(retry);
  await waitFor(() => expect(formRequests).toBe(2));
  await waitFor(() => expect(screen.getByRole('button', { name: /Retry/ })).toHaveAttribute('data-pending', 'true'));
  expect(screen.getByRole('alert')).toHaveTextContent('Could not load the form');
  expectNoEditor();

  await act(async () => release());
  expect(await findName('Form 1')).toBeTruthy();
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.queryByText('Unsaved changes')).toBeNull();
});

it('shows no editor while a first load waits for the network, and loads after reconnecting', async () => {
  onlineManager.setOnline(false);
  mount('/forms/1');
  expectNoEditor();
  expect(screen.queryByRole('alert')).toBeNull();
  expect(formRequests).toBe(0);

  await act(async () => onlineManager.setOnline(true));
  expect(await findName('Form 1')).toBeTruthy();
});

it('keeps none of the previous values or errors when moving between forms', async () => {
  replies.set(2, 500);
  const { go } = mount('/forms/1');
  await findName('Form 1');
  type('Draft of form 1');

  await go('/forms/2');
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not load the form');
  expectNoEditor();

  replies.set(3, 'pending');
  await go('/forms/3');
  expect(screen.queryByRole('alert')).toBeNull();
  expectNoEditor();
  await act(async () => release());
  expect(await findName('Form 3')).toBeTruthy();
  expect(writes).toEqual([]);
});

it('saves a form that was opened before with its own values, to its own id', async () => {
  const { go } = mount('/forms/2');
  await findName('Form 2');
  await go('/forms/1');
  await findName('Form 1');
  type('Draft of form 1');

  await go('/forms/2');
  expect(nameInput()).toHaveValue('Form 2');
  type('Form 2 revised');
  save();
  await waitFor(() => expect(writes).toHaveLength(1));
  expect(writes[0]).toMatchObject({
    method: 'PUT',
    path: '/api/forms/2',
    body: { name: 'Form 2 revised', fields: [{ id: 20, name: 'Question 2' }] },
  });
});

it('takes over the copy the server stored, with the ids of new fields', async () => {
  mount('/forms/1');
  await findName('Form 1');
  type('Form 1 revised');
  changes.set(1, { name: 'Form 1 revised', fields: [{ ...stored(1).fields[0], id: 11 }] });
  save();
  await waitFor(() => expect(formRequests).toBe(2));
  await waitFor(() => expect(screen.queryByText('Unsaved changes')).toBeNull());

  type('Form 1 again');
  save();
  await waitFor(() => expect(writes).toHaveLength(2));
  expect(writes[1].body).toMatchObject({ name: 'Form 1 again', fields: [{ id: 11 }] });
});

it('drops the queries of the deleted form, not of the one opened meanwhile', async () => {
  const { go, queryClient } = mount('/forms/1');
  await findName('Form 1');
  fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Delete' }));
  fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Delete' }));
  await waitFor(() => expect(writes).toMatchObject([{ method: 'DELETE', path: '/api/forms/1' }]));

  await go('/forms/2');
  await findName('Form 2');
  const cached = (formId: number) => queryClient.getQueryData(UseFormsGetOneKeyFn({ path: { formId } }));
  expect(cached(1)).toBeTruthy();
  await act(async () => releaseDelete());
  await waitFor(() => expect(cached(1)).toBeUndefined());
  expect(cached(2)).toBeTruthy();
});

it('starts a create empty after a form, and shows a form its stored values after a draft', async () => {
  const { go } = mount('/forms/1');
  await findName('Form 1');

  await go('/forms/new?scope=resource&resourceId=7');
  expect(nameInput()).toHaveValue('');
  expect(screen.getByText('No fields')).toBeTruthy();
  type('New draft');

  await go('/forms/1');
  expect(await findName('Form 1')).toBeTruthy();
  expect(screen.queryByText('Unsaved changes')).toBeNull();
});

it('keeps unsaved input when only the tab changes or a later refresh fails', async () => {
  const { go, queryClient } = mount('/forms/1');
  await findName('Form 1');
  type('Unsaved name');

  await go('/forms/1?tab=submissions');
  await go('/forms/1');
  expect(nameInput()).toHaveValue('Unsaved name');

  replies.set(1, 500);
  await act(() => queryClient.refetchQueries());
  expect(
    queryClient
      .getQueryCache()
      .findAll()
      .some((query) => query.state.status === 'error'),
  ).toBe(true);
  expect(nameInput()).toHaveValue('Unsaved name');
  expect(screen.queryByRole('alert')).toBeNull();
});

it('does not take a deleted form asked for again for a failed load', async () => {
  replies.set(1, 404);
  const { queryClient } = mount('/forms/1');
  await waitFor(() => expect(document.querySelector('[data-cy="deleted-form-submissions"]')).not.toBeNull());

  replies.set(1, 'pending');
  act(() => void queryClient.refetchQueries());
  await waitFor(() => expect(formRequests).toBe(2));
  expect(screen.queryByText('Could not load the form')).toBeNull();
  await waitFor(() => expect(document.querySelector('[data-cy="deleted-form-submissions"]')).toBeNull());
  expectNoEditor();
  await act(async () => release());
});

it('replaces the editor once a refresh says that the form was deleted', async () => {
  const { queryClient } = mount('/forms/1');
  await findName('Form 1');
  replies.set(1, 404);
  await act(() => queryClient.refetchQueries());
  await waitFor(() => expect(document.querySelector('[data-cy="deleted-form-submissions"]')).not.toBeNull());
  expectNoEditor();
});

it('says that the number of resources is unknown when their list failed to load, and still saves', async () => {
  resourcesFail = true;
  mount('/forms/1');
  await findName('Form 1');
  expect(await screen.findByText(/It is not known how many resources use this form/)).toBeTruthy();
  type('Form 1 revised');
  save();
  await waitFor(() => expect(writes).toHaveLength(1));
});
