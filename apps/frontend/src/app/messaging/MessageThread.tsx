// Conversation thread with paginated history and a reply composer
// FEATURE: Messaging thread view and composer

import { Spinner, TextArea, cn } from '@heroui/react';
import { Link } from 'react-router-dom';
import { SendIcon, BoxIcon, XIcon } from 'lucide-react';
import {
  MessageReferenceType,
  UseMessagingListMessagesKeyFn,
  useMessagingListMessages,
  useMessagingSendMessage,
  useGetOneResourceById,
} from '@attraccess/react-query-client';
import { useQueryClient } from '@tanstack/react-query';
import { formatUserDisplayName } from '@attraccess/shared';
import { FormEvent, KeyboardEvent, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Button, useDateTimeFormatter, useTranslations } from '@attraccess/plugins-frontend-ui';
import en from './en.json';
import de from './de.json';
import { applyIncomingMessage, withNewerMessages } from './messageCache';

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
  const [draft, setDraft] = useState(pendingDraft ?? '');
  // How many messages are shown, and how many were asked for with "Load older".
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [wantedLimit, setWantedLimit] = useState(PAGE_SIZE);
  const [attachedResourceId, setAttachedResourceId] = useState<number | undefined>(pendingResourceId);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  /** The message that has to stay where it is while older ones appear above it. */
  const anchorRef = useRef<{ element: Element; top: number } | null>(null);

  useEffect(() => {
    setAttachedResourceId(pendingResourceId);
  }, [pendingResourceId, conversationId]);

  const { data: attachedResource } = useGetOneResourceById({ path: { id: attachedResourceId as number } }, undefined, {
    enabled: !!attachedResourceId,
  });

  const { data, isLoading } = useMessagingListMessages(
    { path: { id: conversationId }, query: { page: 1, limit } },
    undefined,
    // `older` has just loaded a longer list: showing it is no reason to ask for it again.
    { staleTime: limit > PAGE_SIZE ? 5_000 : 0 },
  );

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

  const { mutate: sendMessage, isPending: isSending } = useMessagingSendMessage(undefined, {
    onSuccess: (created) => {
      setDraft('');
      setAttachedResourceId(undefined);
      applyIncomingMessage(queryClient, created, currentUserId);
    },
  });

  const submit = useCallback(() => {
    const content = draft.trim();
    if (!content || isSending) {
      return;
    }
    sendMessage(
      {
        path: { id: conversationId },
        body: attachedResourceId
          ? { content, referenceType: MessageReferenceType.RESOURCE, referenceId: attachedResourceId }
          : { content },
      },
      // Only while the thread is open: it changes the address, which would open a conversation closed meanwhile again.
      { onSuccess: () => onSent?.() },
    );
  }, [attachedResourceId, conversationId, draft, isSending, onSent, sendMessage]);

  const handleSubmit = useCallback(
    (event: FormEvent) => {
      event.preventDefault();
      submit();
    },
    [submit],
  );

  const handleKeyDown = useCallback(
    (event: KeyboardEvent<HTMLTextAreaElement>) => {
      if (event.key === 'Enter' && !event.shiftKey) {
        event.preventDefault();
        submit();
      }
    },
    [submit],
  );

  // Only a newer message moves the view to the end; older ones must not.
  const newestMessageId = messages.at(-1)?.id;
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [newestMessageId]);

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
      <div ref={scrollRef} className="flex-1 overflow-y-auto p-4" data-cy="message-thread-scroll">
        {isLoading && (
          <div className="flex justify-center py-6">
            <Spinner size="sm" />
          </div>
        )}

        {!isLoading && messages.length === 0 && (
          <p className="py-6 text-center text-small text-muted">{t('thread.empty')}</p>
        )}

        {hasOlder && (
          <div className="flex flex-col items-center gap-1 pb-4">
            {isAskingForOlder && older.isError && !older.isFetching && (
              <p role="alert" className="text-center text-small text-danger">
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

      {attachedResourceId && (
        <div className="flex items-center gap-2 border-t border-border px-3 pt-2">
          <span
            className="inline-flex items-center gap-1 rounded-lg border border-border bg-surface-secondary px-2 py-1 text-xs text-surface-secondary-foreground"
            data-cy="composer-resource-reference"
          >
            <BoxIcon size={12} className="shrink-0" />
            <span className="truncate">{attachedResource?.name ?? t('composer.attachedResource')}</span>
            <button
              type="button"
              onClick={() => setAttachedResourceId(undefined)}
              aria-label={t('composer.removeReference')}
              data-cy="composer-remove-reference"
              className="ml-0.5 rounded p-0.5 hover:bg-surface-tertiary"
            >
              <XIcon size={12} />
            </button>
          </span>
        </div>
      )}

      <form
        onSubmit={handleSubmit}
        className={cn('flex items-end gap-2 p-3', attachedResourceId ? '' : 'border-t border-border')}
      >
        <TextArea
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          placeholder={t('composer.placeholder')}
          data-cy="message-composer-input"
          onKeyDown={handleKeyDown}
          fullWidth
          variant="primary"
          rows={2}
          className="flex-1 resize-none"
        />
        <Button
          type="submit"
          variant="primary"
          isIconOnly
          size="lg"
          isPending={isSending}
          isDisabled={draft.trim().length === 0}
          aria-label={t('composer.send')}
          data-cy="message-send-button"
          className="shrink-0"
        >
          <SendIcon size={18} />
        </Button>
      </form>
    </div>
  );
}
