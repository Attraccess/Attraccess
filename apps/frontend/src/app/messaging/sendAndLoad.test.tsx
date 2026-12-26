import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import * as sdk from '@attraccess/react-query-client/sdk';
import { sdkResult } from '../../test-utils/sdk-mock';
import { MessageThread } from './MessageThread';

// A failed send or first load, and the focus: with the real queries and their cache, only the API answers are stubbed.
vi.mock('@attraccess/react-query-client/sdk', async (importOriginal) =>
  (await import('../../test-utils/sdk-mock')).spyOnSdk(await importOriginal<object>()),
);
const toastError = vi.hoisted(() => vi.fn());
vi.mock('../../components/toastProvider', () => ({ useToastMessage: () => ({ error: toastError }) }));

const message = (id: number, content = `Message ${id}`) => ({
  id,
  conversationId: 8,
  senderId: 2,
  content,
  createdAt: '2026-12-20T10:00:00.000Z',
});
type Query = { query: { limit: number } };
const listed = () => vi.mocked(sdk.messagingListMessages);
const sent = () => vi.mocked(sdk.messagingSendMessage);
/** The newest `limit` of `total` messages, newest first, as the server answers. */
const page = (limit: number, total: number) =>
  sdkResult({ total, data: Array.from({ length: Math.min(limit, total) }, (_, index) => message(total - index)) });
const answer = (total = 3) =>
  listed().mockImplementation((async ({ query }: Query) => page(query.limit, total)) as never);
const offline = () => new TypeError('Failed to fetch');
const tooMany = (body: object) => Object.assign(new Error('Too many'), { status: 429, body });

/** A request that stays open until the test answers or refuses it. */
function held(mock: ReturnType<typeof listed> | ReturnType<typeof sent>) {
  const request = { resolve: (_: unknown) => undefined as void, reject: (_: unknown) => undefined as void };
  mock.mockImplementation(
    (() => new Promise((resolve, reject) => Object.assign(request, { resolve, reject }))) as never,
  );
  return request;
}

let client: QueryClient;

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  answer();
  sent().mockImplementation((async () => sdkResult(message(9, 'Sent'))) as never);
  vi.mocked(sdk.getOneResourceById).mockImplementation((async ({ path }: { path: { id: number } }) =>
    sdkResult({ id: path.id, name: path.id === 7 ? 'Saw' : 'Drill' })) as never);
});
afterEach(() => {
  cleanup();
  client.clear();
  vi.clearAllMocks();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  onlineManager.setOnline(true);
});

type ThreadProps = { pendingResourceId?: number; onSent?: () => void };
const thread = (props: ThreadProps = {}) => (
  <QueryClientProvider client={client}>
    <MemoryRouter>
      <MessageThread conversationId={8} currentUserId={1} {...props} />
    </MemoryRouter>
  </QueryClientProvider>
);
const show = (props?: ThreadProps) => render(thread(props));
const input = () => screen.getByRole('textbox') as HTMLTextAreaElement;
const sendButton = () => screen.getByRole('button', { name: /Send/ });
const scroller = () => document.querySelector('[data-cy="message-thread-scroll"]') as HTMLElement;
const spinner = () => scroller().querySelector('[data-slot^="spinner"]');
const retry = () => screen.getByRole('button', { name: /Retry|Try again/ });
const SEND_FAILED = 'The message was not sent. Please try again.';
const LOAD_FAILED = 'The messages could not be loaded.';
const EMPTY = 'No messages in this conversation yet.';

it('reports a failed send, gives text and resource back and sends them again', async () => {
  const onSent = vi.fn();
  show({ pendingResourceId: 7, onSent });
  // The first render of the file is slow on a busy machine.
  await screen.findByText('Saw', undefined, { timeout: 5_000 });
  const request = held(sent());

  await userEvent.type(input(), 'Hello{Enter}');
  expect(input().value).toBe('');
  expect(screen.queryByText('Saw')).toBeNull();
  await act(async () => request.reject(offline()));

  expect(await screen.findByRole('alert')).toHaveProperty('textContent', SEND_FAILED);
  expect(input().value).toBe('Hello');
  expect(screen.getByText('Saw')).toBeTruthy();
  expect(onSent).not.toHaveBeenCalled();
  expect(toastError).not.toHaveBeenCalled();

  // Typing keeps the alert, the start of the next attempt removes it.
  await userEvent.type(input(), '!');
  expect(screen.getByRole('alert')).toBeTruthy();
  const next = held(sent());
  await userEvent.click(sendButton());
  await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
  await act(async () => next.resolve(sdkResult(message(9, 'Sent'))));

  expect(await screen.findByText('Sent')).toBeTruthy();
  expect(screen.queryByRole('alert')).toBeNull();
  expect(sent().mock.lastCall?.[0]).toMatchObject({ body: { content: 'Hello!', referenceId: 7 } });
  expect(onSent).toHaveBeenCalledOnce();
});

it('fails an offline send instead of waiting for the connection', async () => {
  show();
  await screen.findByText('Message 3');
  sent().mockRejectedValue(offline());
  onlineManager.setOnline(false);

  await userEvent.type(input(), 'Hello{Enter}');

  expect(await screen.findByRole('alert')).toHaveProperty('textContent', SEND_FAILED);
  expect(input().value).toBe('Hello');
});

it.each([
  [
    'says how long to wait after too many messages',
    { retryAfterSeconds: 30 },
    'You are sending messages too quickly. Please try again in 30 seconds.',
  ],
  ['says only that it failed when the wait is not known', {}, SEND_FAILED],
])('%s', async (_case, body, text) => {
  show();
  await screen.findByText('Message 3');
  sent().mockRejectedValue(tooMany(body));

  await userEvent.type(input(), 'Hello{Enter}');

  expect(await screen.findByRole('alert')).toHaveProperty('textContent', text);
});

it('shows only the alert in StrictMode, which mounts the composer twice', async () => {
  render(<StrictMode>{thread()}</StrictMode>);
  await screen.findByText('Message 3');
  sent().mockRejectedValue(offline());

  await userEvent.type(input(), 'Hello{Enter}');

  expect(await screen.findByRole('alert')).toHaveProperty('textContent', SEND_FAILED);
  expect(toastError).not.toHaveBeenCalled();
});

it.each([
  ['', offline(), 'One of your messages was not sent. Please open the conversation and write it again.'],
  [
    ' for too many messages',
    tooMany({ retryAfterSeconds: 30 }),
    'You are sending messages too quickly. Please wait 30 seconds, then open the conversation and write your message again.',
  ],
])('shows a toast for a send that fails%s after the thread was closed', async (_case, error, description) => {
  const view = show();
  await screen.findByText('Message 3');
  const request = held(sent());
  await userEvent.type(input(), 'Hello{Enter}');
  view.unmount();

  await act(async () => request.reject(error));

  await waitFor(() => expect(toastError).toHaveBeenCalledOnce());
  expect(toastError).toHaveBeenCalledWith({ title: 'Message not sent', description });
});

it.each([
  ['keeps the text typed meanwhile after success', false, 'next'],
  ['puts the unsent text in front of the text typed meanwhile', true, 'first\nnext'],
])('%s; a second send does nothing', async (_case, fails, value) => {
  show();
  await screen.findByText('Message 3');
  const request = held(sent());
  await userEvent.type(input(), 'first{Enter}');
  await waitFor(() => expect(sent()).toHaveBeenCalledOnce());
  // Pending, but not disabled although the field is empty: that would drop the focus.
  expect(sendButton()).toHaveAttribute('data-pending');
  expect(sendButton()).not.toBeDisabled();

  await userEvent.type(input(), 'next{Enter}');
  await userEvent.click(sendButton());
  expect(input().value).toContain('next');
  expect(sent()).toHaveBeenCalledOnce();

  await act(async () => (fails ? request.reject(offline()) : request.resolve(sdkResult(message(9, 'Sent')))));
  await waitFor(() => expect(client.isMutating()).toBe(0));
  await waitFor(() => expect(input().value).toBe(value));
});

it('keeps the unsent text when a key is pressed at the moment the send fails', async () => {
  show();
  await screen.findByText('Message 3');
  const request = held(sent());
  await userEvent.type(input(), 'first{Enter}');
  await userEvent.type(input(), 'nex');

  await act(async () => {
    request.reject(offline());
    // Microtasks only: the key comes before any render that waits for its turn, as in a busy browser.
    for (let tick = 0; tick < 100 && client.isMutating(); tick++) await Promise.resolve();
    expect(client.isMutating()).toBe(0);
    fireEvent.change(input(), { target: { value: `${input().value}t` } });
  });

  expect(input().value).toBe('first\nnext');
});

it.each([
  ['fails', true],
  ['succeeds', false],
])('keeps a resource handed over while sending when the send %s', async (_case, fails) => {
  const onSent = vi.fn();
  const view = show({ pendingResourceId: 7, onSent });
  await screen.findByText('Saw');
  const request = held(sent());
  await userEvent.type(input(), 'Hello{Enter}');
  view.rerender(thread({ pendingResourceId: 9, onSent }));
  await screen.findByText('Drill');

  await act(async () => (fails ? request.reject(offline()) : request.resolve(sdkResult(message(9, 'Sent')))));

  await screen.findByText(fails ? SEND_FAILED : 'Sent');
  expect(screen.getByText('Drill')).toBeTruthy();
  expect(onSent).not.toHaveBeenCalled();
});

it('shows a failed first load with Retry, never the empty text, and focuses the messages afterwards', async () => {
  listed().mockRejectedValue(offline());
  show();
  expect(await screen.findByRole('alert')).toHaveProperty('textContent', LOAD_FAILED);
  expect(screen.queryByText(EMPTY)).toBeNull();

  const request = held(listed());
  await userEvent.click(retry());
  expect(screen.getByRole('alert')).toHaveProperty('textContent', LOAD_FAILED);
  expect(spinner()).toBeNull();
  await act(async () => request.resolve(page(20, 3)));

  expect(await screen.findByText('Message 3')).toBeTruthy();
  expect(screen.queryByRole('alert')).toBeNull();
  expect(document.activeElement).toBe(scroller());
});

it('leaves the focus where the user moved it while retrying', async () => {
  listed().mockRejectedValue(offline());
  show();
  await screen.findByRole('alert');
  const request = held(listed());
  await userEvent.click(retry());
  await userEvent.click(input());

  await act(async () => request.resolve(page(20, 3)));

  await screen.findByText('Message 3');
  expect(document.activeElement).toBe(input());
});

it('says so when the first load is made offline and loads with the connection', async () => {
  listed().mockRejectedValue(offline());
  onlineManager.setOnline(false);
  show();
  expect(await screen.findByRole('alert')).toHaveProperty('textContent', LOAD_FAILED);
  expect(screen.queryByText(EMPTY)).toBeNull();

  answer();
  act(() => onlineManager.setOnline(true));

  expect(await screen.findByText('Message 3')).toBeTruthy();
});

it('keeps the spinner while the first load is tried again by itself', async () => {
  client.setDefaultOptions({ queries: { retry: 1, retryDelay: 300 } });
  const request = held(listed());
  show();
  await waitFor(() => expect(listed()).toHaveBeenCalledOnce());
  await act(async () => request.reject(offline()));

  await waitFor(() => expect(client.getQueryCache().getAll()[0].state.fetchFailureCount).toBe(1));
  expect(spinner()).toBeTruthy();
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.queryByText(EMPTY)).toBeNull();

  await waitFor(() => expect(listed()).toHaveBeenCalledTimes(2));
  await act(async () => request.reject(offline()));
  expect(await screen.findByRole('alert')).toHaveProperty('textContent', LOAD_FAILED);
  expect(spinner()).toBeNull();
});

it('shows the empty text for a conversation without messages', async () => {
  answer(0);
  show();
  expect(await screen.findByText(EMPTY)).toBeTruthy();
});

it('loads the thread again after a message went out while it could not be loaded', async () => {
  listed().mockRejectedValue(offline());
  show();
  await screen.findByRole('alert');
  answer();

  await userEvent.type(input(), 'Hello{Enter}');

  expect(await screen.findByText('Message 3')).toBeTruthy();
  expect(screen.queryByRole('alert')).toBeNull();
});

it('asks again when a message went out before the first load was answered', async () => {
  const first = held(listed());
  show();
  await waitFor(() => expect(listed()).toHaveBeenCalledOnce());
  answer(4);

  await userEvent.type(input(), 'Hello{Enter}');
  await waitFor(() => expect(listed()).toHaveBeenCalledTimes(2));
  // Read before the message was stored.
  await act(async () => first.resolve(page(20, 3)));

  expect(await screen.findByText('Message 4')).toBeTruthy();
});

it('does not ask again when the first load was answered while sending', async () => {
  const first = held(listed());
  show();
  await waitFor(() => expect(listed()).toHaveBeenCalledOnce());
  const request = held(sent());
  await userEvent.type(input(), 'Hello{Enter}');
  await act(async () => first.resolve(page(20, 3)));
  await screen.findByText('Message 3');

  await act(async () => request.resolve(sdkResult(message(9, 'Sent'))));

  expect(await screen.findByText('Sent')).toBeTruthy();
  await act(async () => new Promise((resolve) => setTimeout(resolve, 20)));
  expect(listed()).toHaveBeenCalledOnce();
});

it.each([
  ['moves the focus to the messages when the last older ones have loaded', false],
  ['leaves the focus where the user moved it', true],
])('%s', async (_case, movesAway) => {
  answer(45);
  show();
  await screen.findByText('Message 45');
  const older = () => screen.getByRole('button', { name: 'Load older messages' });

  // More remain: the button stays and keeps the focus.
  act(() => older().focus());
  await userEvent.keyboard('{Enter}');
  await screen.findByText('Message 6');
  expect(document.activeElement).toBe(older());

  const request = held(listed());
  const focus = vi.spyOn(HTMLElement.prototype, 'focus');
  await userEvent.keyboard('{Enter}');
  await waitFor(() => expect(listed().mock.lastCall?.[0]).toMatchObject({ query: { limit: 60 } }));
  if (movesAway) await userEvent.click(input());
  await act(async () => request.resolve(page(60, 45)));

  await screen.findByText('Message 1');
  expect(screen.queryByRole('button', { name: 'Load older messages' })).toBeNull();
  expect(document.activeElement).toBe(movesAway ? input() : scroller());
  expect(screen.getByRole('region', { name: 'Messages' })).toBe(scroller());
  if (!movesAway) {
    // A browser only focuses it with a tabindex, and would scroll it into view.
    expect(scroller().getAttribute('tabindex')).toBe('-1');
    expect(focus).toHaveBeenLastCalledWith({ preventScroll: true });
    // The window loses the focus, the area keeps it.
    fireEvent.focusOut(scroller());
    expect(scroller().getAttribute('tabindex')).toBe('-1');
  }

  // Without a tabindex of its own again once the focus left: the browser can then put it in the tab order.
  await userEvent.click(input());
  expect(scroller().hasAttribute('tabindex')).toBe(false);
});

it.each([
  ['keeps the end in view when the thread shrinks, e.g. for the send alert', 600, 900],
  ['leaves an earlier place alone when the thread shrinks', 300, 300],
])('%s', async (_case, scrollTop, expected) => {
  let resized = () => undefined as void;
  const observe = vi.fn();
  const disconnect = vi.fn();
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: () => void) {
        resized = callback;
      }
      observe = observe;
      unobserve = vi.fn();
      disconnect = disconnect;
    },
  );
  let height = 300;
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(() => height);
  const view = show();
  await screen.findByText('Message 3');
  expect(observe).toHaveBeenCalledWith(scroller());
  Object.defineProperty(scroller(), 'scrollHeight', { value: 900 });
  scroller().scrollTop = scrollTop;

  height = 250;
  act(() => resized());
  expect(scroller().scrollTop).toBe(expected);

  // Measured against the new height the next time.
  scroller().scrollTop = expected === 900 ? 650 : 600;
  height = 200;
  act(() => resized());
  expect(scroller().scrollTop).toBe(expected === 900 ? 900 : 600);

  view.unmount();
  expect(disconnect).toHaveBeenCalled();
});
