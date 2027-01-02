// Conversation thread with paginated history, above the reply composer
// FEATURE: Messaging thread view and composer

import { Spinner, cn } from '@heroui/react';
import { Link } from 'react-router-dom';
import { BoxIcon } from 'lucide-react';
import { UseMessagingListMessagesKeyFn, useMessagingListMessages } from '@attraccess/react-query-client';
import { useQueryClient } from '@tanstack/react-query';
import { formatUserDisplayName } from '@attraccess/shared';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Button,
  DataTableLoadError,
  useDataTableQuery,
  useDateTimeFormatter,
  useTranslations,
} from '@attraccess/plugins-frontend-ui';
import en from './en.json';
import de from './de.json';
import { withNewerMessages } from './messageCache';
import { MessageComposer } from './MessageComposer';

export interface Props {
  conversationId: number;
  currentUserId: number;
  pendingResourceId?: number;
  /** Text the composer starts with. */
  pendingDraft?: string;
  /** Names the sender above each message of others, needed with more than one of them. */
  showSenderNames?: boolean;
  /** Called after a message went out, so the page can drop the text and resource it handed over. */
  onSent?: () => void;
}

export const PAGE_SIZE = 20;

const listKey = (conversationId: number, limit: number) =>
  UseMessagingListMessagesKeyFn({ path: { id: conversationId }, query: { page: 1, limit } });

export function MessageThread(props: Props) {
  const formatDateTime = useDateTimeFormatter({ showSeconds: true });
  const { conversationId, currentUserId, pendingResourceId, pendingDraft, showSenderNames, onSent } = props;

  const { t } = useTranslations({ en, de });
  const queryClient = useQueryClient();
  // How many messages are shown, and how many were asked for with "Load older".
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [wantedLimit, setWantedLimit] = useState(PAGE_SIZE);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  // Focus on a button that disappears goes to the messages, not to the page. Not to the composer: that opens the
  // keyboard on phones.
  const keepFocus = useCallback((node: HTMLDivElement | null) => {
    if (!node) return;
    return () => {
      const area = scrollRef.current;
      if (!area || !node.contains(document.activeElement)) return;
      // Only while it holds this focus: a lasting -1 would take the area out of the tab order, where browsers put a
      // scroll area without links or buttons so that the keyboard can scroll it.
      area.tabIndex = -1;
      area.focus({ preventScroll: true });
    };
  }, []);
  /** The message that has to stay where it is while older ones appear above it. */
  const anchorRef = useRef<{ element: Element; top: number } | null>(null);

  const list = useMessagingListMessages({ path: { id: conversationId }, query: { page: 1, limit } }, undefined, {
    // `older` has just loaded a longer list: showing it is no reason to ask for it again.
    staleTime: limit > PAGE_SIZE ? 5_000 : 0,
    // Offline the first load fails and says so, and is asked for again with the connection.
    networkMode: 'always',
    refetchOnReconnect: true,
  });
  const { data } = list;
  const load = useDataTableQuery(list, { resetKey: conversationId, errorMessage: { title: t('thread.loadFailed') } });

  const messages = useMemo(() => (data ? [...data.data].reverse() : []), [data]);
  const hasOlder = data ? data.total > data.data.length : false;

  // The longer list loads beside the shown one, which stays until it arrived, also when it fails.
  const isAskingForOlder = wantedLimit > limit;
  const older = useMessagingListMessages(
    { path: { id: conversationId }, query: { page: 1, limit: wantedLimit } },
    undefined,
    // Offline the request fails and says so, instead of waiting without a word.
    { enabled: isAskingForOlder, networkMode: 'always' },
  );
  const olderLoaded = isAskingForOlder ? older.data : undefined;

  useEffect(() => {
    if (!olderLoaded) return;
    const complete = withNewerMessages(olderLoaded, data?.data ?? []);
    if (complete !== olderLoaded) queryClient.setQueryData(listKey(conversationId, wantedLimit), complete);
    const element = listRef.current?.firstElementChild;
    anchorRef.current = element ? { element, top: element.getBoundingClientRect().top } : null;
    setLimit(wantedLimit);
  }, [olderLoaded, data, conversationId, queryClient, wantedLimit]);

  useLayoutEffect(() => {
    const anchor = anchorRef.current;
    if (!anchor || !scrollRef.current) return;
    anchorRef.current = null;
    // Zero where the browser anchored the scroll position itself.
    scrollRef.current.scrollTop += anchor.element.getBoundingClientRect().top - anchor.top;
  }, [messages]);

  const loadOlder = () => {
    // Until one was asked for, `older` is the shown page's own query: its failed refresh says nothing about older ones.
    if (isAskingForOlder && older.isError) {
      void older.refetch();
      return;
    }
    // A list kept from an earlier visit may lack newer messages that are shown now.
    queryClient.removeQueries({ queryKey: listKey(conversationId, limit + PAGE_SIZE), exact: true });
    setWantedLimit(limit + PAGE_SIZE);
  };

  // A sent message is not added to a list that never loaded, so that one is asked for again.
  const reloadUnloaded = () => {
    const filters = { queryKey: listKey(conversationId, PAGE_SIZE), exact: true };
    // Not `data`, which is from when the message was sent: the list may have loaded since.
    if (queryClient.getQueryData(filters.queryKey)) return;
    // A load already under way may have been answered before the message was stored.
    void queryClient.cancelQueries(filters).then(() => queryClient.refetchQueries(filters));
  };

  // Only a newer message moves the view to the end; older ones must not.
  const newestMessageId = messages.at(-1)?.id;
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [newestMessageId]);

  // A growing composer, e.g. with the alert of a failed send, must not cover the end the thread was showing.
  useEffect(() => {
    const area = scrollRef.current;
    if (!area) return;
    let height = area.clientHeight;
    const observer = new ResizeObserver(() => {
      const shrunkAtEnd = area.clientHeight < height && area.scrollHeight - area.scrollTop - height <= 2;
      height = area.clientHeight;
      if (shrunkAtEnd) area.scrollTop = area.scrollHeight;
    });
    observer.observe(area);
    return () => observer.disconnect();
  }, []);

  // The mobile keyboard shrinks the thread without moving its scroll position,
  // which would strand the newest message off screen.
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) {
      return;
    }
    const scrollToBottom = () => bottomRef.current?.scrollIntoView({ block: 'end' });
    viewport.addEventListener('resize', scrollToBottom);
    return () => viewport.removeEventListener('resize', scrollToBottom);
  }, []);

  return (
    <div className="flex h-full flex-col">
      <div
        ref={scrollRef}
        role="region"
        aria-label={t('title')}
        onBlur={({ target, currentTarget }) => {
          // Also fired when the window loses the focus, which the area then keeps.
          if (target === currentTarget && document.activeElement !== currentTarget) {
            currentTarget.removeAttribute('tabindex');
          }
        }}
        className="flex-1 overflow-y-auto p-4 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus"
        data-cy="message-thread-scroll"
      >
        {load.isLoading && (
          <div className="flex justify-center py-6">
            <Spinner size="sm" />
          </div>
        )}

        {load.error && (
          <div ref={keepFocus}>
            <DataTableLoadError error={load.error} data-cy="message-thread" />
          </div>
        )}

        {data && messages.length === 0 && <p className="py-6 text-center text-small text-muted">{t('thread.empty')}</p>}

        {hasOlder && (
          <div ref={keepFocus} className="flex flex-col items-center gap-1 pb-4">
            {isAskingForOlder && older.isError && !older.isFetching && (
              <p role="alert" className="text-center text-sm text-danger">
                {t('thread.loadOlderFailed')}
              </p>
            )}
            <Button variant="ghost" size="sm" isPending={isAskingForOlder && older.isFetching} onPress={loadOlder}>
              {t('thread.loadOlder')}
            </Button>
          </div>
        )}

        <div ref={listRef} className="flex flex-col gap-2">
          {messages.map((message) => {
            const isOwn = message.senderId === currentUserId;
            return (
              <div
                key={message.id}
                className={cn('flex flex-col', isOwn ? 'items-end' : 'items-start')}
                data-cy={`message-${message.id}`}
              >
                {showSenderNames && !isOwn && message.sender && (
                  <span className="mb-0.5 text-xs text-muted" data-cy={`message-sender-${message.id}`}>
                    {formatUserDisplayName(message.sender)}
                  </span>
                )}
                <div
                  className={cn(
                    'max-w-[75%] whitespace-pre-wrap break-words rounded-2xl px-3 py-2 text-small',
                    isOwn
                      ? 'bg-accent text-accent-foreground'
                      : 'bg-surface-secondary text-surface-secondary-foreground',
                  )}
                >
                  {message.content}
                </div>
                {message.referenceLabel && (
                  <Link
                    to={message.referenceUrl ?? '#'}
                    className={cn(
                      'mt-1 inline-flex max-w-[75%] items-center gap-1 rounded-lg border px-2 py-1 text-xs',
                      'border-border bg-surface-secondary text-surface-secondary-foreground hover:bg-surface-tertiary',
                    )}
                    data-cy={`message-reference-${message.id}`}
                  >
                    <BoxIcon size={12} className="shrink-0" />
                    <span className="truncate">{message.referenceLabel}</span>
                  </Link>
                )}
                <span className="mt-0.5 text-xs text-muted">{formatDateTime(message.createdAt)}</span>
              </div>
            );
          })}
        </div>
        <div ref={bottomRef} />
      </div>

      <MessageComposer
        // A draft and its send belong to one conversation.
        key={conversationId}
        conversationId={conversationId}
        currentUserId={currentUserId}
        pendingResourceId={pendingResourceId}
        pendingDraft={pendingDraft}
        onSent={onSent}
        onStored={reloadUnloaded}
      />
    </div>
  );
}
