import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import type { ConversationListItemDto } from '@attraccess/react-query-client';
import { MessagesPage } from './index';
import de from './de.json';
import en from './en.json';

const group = {
  id: 7,
  kind: 'introduction',
  otherParticipant: null,
  participants: [
    { id: 3, username: 'bea', firstName: 'Bea', lastName: 'Berg' },
    { id: 2, username: 'ada' },
  ],
  introduction: { resourceId: 12, resourceName: 'Lathe', requesterId: 2 },
  unreadCount: 2,
} as unknown as ConversationListItemDto;

const state = vi.hoisted(() => ({ conversations: [] as unknown[], sent: undefined as undefined | (() => void) }));
vi.mock('../../hooks/useAuth', () => ({
  useAuth: () => ({ user: { id: 1 }, hasPermission: () => false }),
}));
vi.mock('@attraccess/react-query-client', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useMessagingListConversations: () => ({ data: state.conversations, isLoading: false }),
  useMessagingMarkConversationRead: () => ({ mutate: vi.fn() }),
  useMessagingSendMessage: (_key: unknown, options: { onSuccess: (created: unknown) => void }) => ({
    // The handler of the call runs after the one of the hook.
    mutate: (_request: unknown, call: { onSuccess: () => void }) => {
      options.onSuccess({ id: 9, senderId: 1, content: 'x', createdAt: '2026-01-04', conversationId: 7 });
      call.onSuccess();
    },
    isPending: false,
  }),
  useGetOneResourceById: () => ({ data: { name: 'Lathe' } }),
  useMessagingListMessages: () => ({
    isLoading: false,
    data: {
      total: 3,
      data: [
        { id: 3, senderId: 1, content: 'Mine', createdAt: '2026-01-03', sender: { id: 1, username: 'me' } },
        { id: 2, senderId: 3, content: 'Sure', createdAt: '2026-01-02', sender: group.participants[0] },
        { id: 1, senderId: 2, content: 'Hi', createdAt: '2026-01-01', sender: group.participants[1] },
      ],
    },
  }),
}));

afterEach(cleanup);

const cy = (name: string) => document.querySelector(`[data-cy="${name}"]`) as HTMLElement | null;

function LocationProbe() {
  const location = useLocation();
  return <output data-cy="location">{`${location.search}|${JSON.stringify(location.state)}`}</output>;
}

function mount(entry: string | { pathname: string; search: string; state: unknown }) {
  Element.prototype.scrollIntoView = vi.fn();
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={[entry]}>
        <MessagesPage />
        <LocationProbe />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

it('titles a group by its subject, lists the members with the asker first and names each other sender', () => {
  state.conversations = [group];
  mount('/messages?conversation=7');

  // Inbox row and thread header.
  expect(screen.getAllByText('Introduction: Lathe')).toHaveLength(2);
  expect(cy('conversation-item-7')).toHaveTextContent('ada, Bea Berg');
  expect(cy('thread-members')).toHaveTextContent('ada, Bea Berg');
  expect(cy('message-sender-1')).toHaveTextContent('ada');
  expect(cy('message-sender-2')).toHaveTextContent('Bea Berg');
  expect(cy('message-sender-3')).toBeNull();
});

it('keeps sender names out of 1:1 conversations', () => {
  state.conversations = [{ id: 7, otherParticipant: { id: 2, username: 'ada' }, participants: [], unreadCount: 0 }];
  mount('/messages?conversation=7');

  expect(cy('message-sender-1')).toBeNull();
  expect(cy('thread-members')).toBeNull();
});

it('starts the reply with the text handed over by the caller', () => {
  state.conversations = [group];
  mount({
    pathname: '/messages',
    search: '?conversation=7&resourceRef=12',
    state: { draft: 'An introduction, please' },
  });

  expect(cy('message-composer-input')).toHaveValue('An introduction, please');
  expect(cy('composer-resource-reference')).toHaveTextContent('Lathe');
});

it('drops the handed-over text and resource from the address once it was sent', () => {
  state.conversations = [group];
  mount({
    pathname: '/messages',
    search: '?conversation=7&resourceRef=12',
    state: { draft: 'An introduction, please' },
  });
  expect(cy('location')).toHaveTextContent('resourceRef=12');

  fireEvent.click(cy('message-send-button') as HTMLElement);

  expect(cy('location')).toHaveTextContent('?conversation=7|null');
});

it('titles a request for help by its machine, also once the machine is gone', () => {
  const help = { ...group, kind: 'machine-help', introduction: null };
  state.conversations = [{ ...help, machineHelp: { resourceId: 12, resourceName: 'Lathe', requesterId: 2 } }];
  mount('/messages?conversation=7');
  expect(screen.getAllByText('Help needed: Lathe')).toHaveLength(2);
  expect(cy('conversation-item-7')).toHaveTextContent('ada, Bea Berg');
  cleanup();

  state.conversations = [{ ...help, machineHelp: { resourceId: null, resourceName: null, requesterId: 2 } }];
  mount('/messages?conversation=7');
  expect(screen.getAllByText(en.conversations.machineHelpFallbackTitle).length).toBeGreaterThan(0);
});

it('has the group titles in both languages', () => {
  for (const { conversations } of [en, de]) {
    expect(conversations.introductionTitle).toContain('{{resource}}');
    expect(conversations.machineHelpTitle).toContain('{{resource}}');
  }
});
