import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import * as sdk from '@attraccess/react-query-client/sdk';
import { sdkResult } from '../../test-utils/sdk-mock';
import { applyIncomingMessage } from './messageCache';
import { MessageThread } from './MessageThread';

// "Load older" with the real query and its cache: only the API answers are stubbed.
vi.mock('@attraccess/react-query-client/sdk', async (importOriginal) =>
  (await import('../../test-utils/sdk-mock')).spyOnSdk(await importOriginal<object>()),
);

const TOTAL = 45;
const message = (id: number) => ({
  id,
  conversationId: 8,
  senderId: 2,
  content: `Message ${id}`,
  createdAt: '2026-12-20T10:00:00.000Z',
});
/** The newest `limit` messages, newest first, as the server answers. */
const page = (limit: number) => ({
  total: TOTAL,
  data: Array.from({ length: Math.min(limit, TOTAL) }, (_, index) => message(TOTAL - index)),
});

type Query = { query: { limit: number } };
const listed = () => vi.mocked(sdk.messagingListMessages);
const answer = () => listed().mockImplementation((async ({ query }: Query) => sdkResult(page(query.limit))) as never);

let client: QueryClient;
const scrollIntoView = vi.fn();

beforeEach(() => {
  Element.prototype.scrollIntoView = scrollIntoView;
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  answer();
});
afterEach(() => {
  cleanup();
  client.clear();
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

function show() {
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <MessageThread conversationId={8} currentUserId={1} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}
const loadOlder = () => userEvent.click(screen.getByRole('button', { name: 'Load older messages' }));
const scroller = () => document.querySelector('[data-cy="message-thread-scroll"]') as HTMLElement;

it('keeps the loaded messages and the message at the top where it was', async () => {
  // Each message is 10 px high: a message's place is its index in the list.
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const siblings = Array.from(this.parentElement?.children ?? []);
    return { top: siblings.indexOf(this) * 10 } as DOMRect;
  });
  show();
  await screen.findByText('Message 45');
  let scrollTop = 0;
  Object.defineProperty(scroller(), 'scrollTop', { get: () => scrollTop, set: (value) => (scrollTop = value) });
  scrollIntoView.mockClear();

  let arrive: () => void = () => undefined;
  listed().mockImplementation(
    (({ query }: Query) =>
      new Promise((resolve) => {
        arrive = () => resolve(sdkResult(page(query.limit)));
      })) as never,
  );
  await loadOlder();

  // Meanwhile: no blank thread and no spinner in its place.
  expect(screen.getByText('Message 45')).toBeTruthy();
  expect(screen.queryByText('Message 25')).toBeNull();
  expect(screen.queryByText('No messages in this conversation yet.')).toBeNull();

  answer();
  await act(async () => arrive());

  expect(await screen.findByText('Message 6')).toBeTruthy();
  // 20 messages appeared above the former first one.
  expect(scrollTop).toBe(200);
  expect(scrollIntoView).not.toHaveBeenCalled();

  // A new message still scrolls to the end.
  act(() => applyIncomingMessage(client, message(46) as never, 1));
  await screen.findByText('Message 46');
  await waitFor(() => expect(scrollIntoView).toHaveBeenCalledWith({ behavior: 'smooth' }));
});

it('says that older messages could not be loaded, keeps the others and tries again', async () => {
  show();
  await screen.findByText('Message 45');

  listed().mockRejectedValue(new TypeError('offline'));
  await loadOlder();

  expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'Older messages could not be loaded.');
  expect(screen.getByText('Message 45')).toBeTruthy();
  expect(screen.queryByText('No messages in this conversation yet.')).toBeNull();

  answer();
  await loadOlder();
  expect(await screen.findByText('Message 6')).toBeTruthy();
  expect(screen.queryByRole('alert')).toBeNull();
});

it('asks for older messages at once after a refresh of the shown ones failed', async () => {
  show();
  await screen.findByText('Message 45');

  listed().mockRejectedValue(new TypeError('offline'));
  await act(() => client.refetchQueries());
  // Anything that renders the thread again hands the button that failed refresh.
  await userEvent.type(screen.getByRole('textbox'), 'x');

  answer();
  await loadOlder();
  expect(await screen.findByText('Message 6')).toBeTruthy();
});
