import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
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
  vi.mocked(sdk.getOneResourceById).mockImplementation((async () => sdkResult({ id: 7, name: 'Saw' })) as never);
});
afterEach(() => {
  cleanup();
  client.clear();
  vi.resetAllMocks();
  onlineManager.setOnline(true);
});

function show(props: { pendingResourceId?: number; onSent?: () => void } = {}) {
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <MessageThread conversationId={8} currentUserId={1} {...props} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}
const input = () => screen.getByRole('textbox') as HTMLTextAreaElement;
const sendButton = () => screen.getByRole('button', { name: /Send/ });
const scroller = () => document.querySelector('[data-cy="message-thread-scroll"]') as HTMLElement;
const retry = () => screen.getByRole('button', { name: /Retry|Try again/ });
const SEND_FAILED = 'The message was not sent. Please try again.';
const LOAD_FAILED = 'The messages could not be loaded.';
const EMPTY = 'No messages in this conversation yet.';

it('reports a failed send, gives text and resource back and sends them again', async () => {
  const onSent = vi.fn();
  show({ pendingResourceId: 7, onSent });
  await screen.findByText('Saw');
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

  // Typing keeps the alert, the next attempt removes it.
  await userEvent.type(input(), '!');
  expect(screen.getByRole('alert')).toBeTruthy();
  sent().mockImplementation((async () => sdkResult(message(9, 'Sent'))) as never);
  await userEvent.click(sendButton());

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

it('says how long to wait after too many messages', async () => {
  show();
  await screen.findByText('Message 3');
  sent().mockRejectedValue(Object.assign(new Error('Too many'), { status: 429, body: { retryAfterSeconds: 30 } }));

  await userEvent.type(input(), 'Hello{Enter}');

  expect(await screen.findByRole('alert')).toHaveProperty(
    'textContent',
    'You are sending messages too quickly. Please try again in 30 s.',
  );
});

it('shows a toast for a send that fails after the thread was closed', async () => {
  const view = show();
  await screen.findByText('Message 3');
  const request = held(sent());
  await userEvent.type(input(), 'Hello{Enter}');
  view.unmount();

  await act(async () => request.reject(offline()));

  await waitFor(() => expect(toastError).toHaveBeenCalledOnce());
  expect(toastError).toHaveBeenCalledWith({
    title: 'Message not sent',
    description: 'One of your messages was not sent. Please open the conversation and write it again.',
  });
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

  await userEvent.type(input(), 'next{Enter}');
  await userEvent.click(sendButton());
  expect(input().value).toContain('next');
  expect(sent()).toHaveBeenCalledOnce();
  expect(sendButton()).not.toBeDisabled();

  await act(async () => (fails ? request.reject(offline()) : request.resolve(sdkResult(message(9, 'Sent')))));
  await waitFor(() => expect(client.isMutating()).toBe(0));
  await waitFor(() => expect(input().value).toBe(value));
});

it('shows a failed first load with Retry, never the empty text, and focuses the messages afterwards', async () => {
  listed().mockRejectedValue(offline());
  show();
  expect(await screen.findByRole('alert')).toHaveProperty('textContent', LOAD_FAILED);
  expect(screen.queryByText(EMPTY)).toBeNull();

  const request = held(listed());
  await userEvent.click(retry());
  expect(screen.getByRole('alert')).toHaveProperty('textContent', LOAD_FAILED);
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

it.each([
  ['moves the focus to the messages when the last older ones have loaded', false],
  ['leaves the focus where the user moved it', true],
])('%s', async (_case, movesAway) => {
  answer(45);
  show();
  await screen.findByText('Message 45');
  const older = () => screen.getByRole('button', { name: 'Load older messages' });

  // More remain: the button stays and keeps the focus.
  older().focus();
  await userEvent.keyboard('{Enter}');
  await screen.findByText('Message 6');
  expect(document.activeElement).toBe(older());

  const request = held(listed());
  await userEvent.keyboard('{Enter}');
  if (movesAway) await userEvent.click(input());
  await act(async () => request.resolve(page(60, 45)));

  await screen.findByText('Message 1');
  expect(screen.queryByRole('button', { name: 'Load older messages' })).toBeNull();
  expect(document.activeElement).toBe(movesAway ? input() : scroller());
  expect(screen.getByRole('region', { name: 'Messages' })).toBe(scroller());

  // Without a tabindex of its own again once the focus left: the browser can then put it in the tab order.
  await userEvent.click(input());
  expect(scroller().hasAttribute('tabindex')).toBe(false);
});

it.each([
  ['keeps the end in view when the thread shrinks, e.g. for the send alert', 600, 900],
  ['leaves an earlier place alone when the thread shrinks', 300, 300],
])('%s', async (_case, scrollTop, expected) => {
  let resized = () => undefined as void;
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: () => void) {
        resized = callback;
      }
      observe = vi.fn();
      unobserve = vi.fn();
      disconnect = vi.fn();
    },
  );
  let height = 300;
  const clientHeight = vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(() => height);
  show();
  await screen.findByText('Message 3');
  Object.defineProperty(scroller(), 'scrollHeight', { value: 900 });
  scroller().scrollTop = scrollTop;

  height = 250;
  act(() => resized());

  expect(scroller().scrollTop).toBe(expected);
  clientHeight.mockRestore();
  vi.unstubAllGlobals();
});
