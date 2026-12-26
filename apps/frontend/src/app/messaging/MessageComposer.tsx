// Reply composer of a conversation: draft, attached resource and sending, with a report of a failed send
// FEATURE: Messaging thread view and composer

import { TextArea } from '@heroui/react';
import { SendIcon, BoxIcon, XIcon } from 'lucide-react';
import { MessageReferenceType, useGetOneResourceById, useMessagingSendMessage } from '@attraccess/react-query-client';
import { useQueryClient } from '@tanstack/react-query';
import { FormEvent, KeyboardEvent, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Button, useTranslations } from '@attraccess/plugins-frontend-ui';
import en from './en.json';
import de from './de.json';
import { useToastMessage } from '../../components/toastProvider';
import { getRetryAfterSeconds } from '../../utils/retryAfterSeconds';
import { applyIncomingMessage } from './messageCache';

export interface Props {
  conversationId: number;
  currentUserId: number;
  pendingResourceId?: number;
  /** Text the composer starts with. */
  pendingDraft?: string;
  /**
   * Called after a message went out, so the page can drop the text and resource it handed over. Not once the composer
   * is closed or another resource was handed over.
   */
  onSent?: () => void;
  /** Called after each message that went out while the composer is shown. */
  onStored: () => void;
}

export function MessageComposer(props: Props) {
  const { conversationId, currentUserId, pendingResourceId, pendingDraft, onSent, onStored } = props;

  const { t } = useTranslations({ en, de });
  const queryClient = useQueryClient();
  const toast = useToastMessage();
  const [draft, setDraft] = useState(pendingDraft ?? '');
  const [attachedResourceId, setAttachedResourceId] = useState<number | undefined>(pendingResourceId);
  const isOpenRef = useRef(true);
  const pendingResourceRef = useRef(pendingResourceId);

  useEffect(() => {
    isOpenRef.current = true;
    return () => {
      isOpenRef.current = false;
    };
  }, []);

  useEffect(() => {
    pendingResourceRef.current = pendingResourceId;
    setAttachedResourceId(pendingResourceId);
  }, [pendingResourceId]);

  const { data: attachedResource } = useGetOneResourceById({ path: { id: attachedResourceId as number } }, undefined, {
    enabled: !!attachedResourceId,
  });

  const {
    mutate: sendMessage,
    isPending: isSending,
    error: sendError,
  } = useMessagingSendMessage(undefined, {
    // Offline the send fails and says so, instead of waiting for the connection.
    networkMode: 'always',
    onSuccess: (created) => applyIncomingMessage(queryClient, created, currentUserId),
    // With the composer gone, only a toast can still say it.
    onError: (error) => {
      if (isOpenRef.current) return;
      const seconds = getRetryAfterSeconds(error as Error);
      toast.error({
        title: t('toast.sendFailedTitle'),
        description: seconds ? t('toast.sendRateLimitedDescription', { seconds }) : t('toast.sendFailedDescription'),
      });
    },
  });
  const secondsToWait = sendError ? getRetryAfterSeconds(sendError as Error) : '';

  const submit = () => {
    const content = draft.trim();
    if (!content || isSending) {
      return;
    }
    const unsent = draft;
    const unsentResourceId = attachedResourceId;
    const handedOverResourceId = pendingResourceRef.current;
    // Cleared now, so that whatever is typed while sending is a new text.
    setDraft('');
    setAttachedResourceId(undefined);
    sendMessage(
      {
        path: { id: conversationId },
        body: unsentResourceId
          ? { content, referenceType: MessageReferenceType.RESOURCE, referenceId: unsentResourceId }
          : { content },
      },
      // Both only run while the thread is open.
      {
        onSuccess: () => {
          onStored();
          // It changes the address, which would open a closed conversation again, or drop a resource handed over since.
          if (pendingResourceRef.current === handedOverResourceId) onSent?.();
        },
        onError: () => {
          // At once: a key pressed before a later render would replace the text with what the field still shows.
          flushSync(() => {
            setDraft((typed) => (typed ? `${unsent}\n${typed}` : unsent));
            setAttachedResourceId((attached) => attached ?? unsentResourceId);
          });
        },
      },
    );
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    submit();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      submit();
    }
  };

  return (
    <div className="border-t border-border">
      {sendError && (
        <p role="alert" className="px-3 pt-2 text-sm text-danger">
          {secondsToWait ? t('composer.sendRateLimited', { seconds: secondsToWait }) : t('composer.sendFailed')}
        </p>
      )}

      {attachedResourceId && (
        <div className="flex items-center gap-2 px-3 pt-2">
          <span
            className="inline-flex min-w-0 max-w-full items-center gap-1 rounded-lg border border-border bg-surface-secondary px-2 py-1 text-xs text-surface-secondary-foreground"
            data-cy="composer-resource-reference"
          >
            <BoxIcon size={12} className="shrink-0" />
            <span className="truncate">{attachedResource?.name ?? t('composer.attachedResource')}</span>
            <button
              type="button"
              onClick={() => setAttachedResourceId(undefined)}
              aria-label={t('composer.removeReference')}
              data-cy="composer-remove-reference"
              className="ml-0.5 shrink-0 rounded p-0.5 hover:bg-surface-tertiary"
            >
              <XIcon size={12} />
            </button>
          </span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="flex items-end gap-2 p-3">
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
          // Not while sending: a disabled button would drop the focus.
          isDisabled={!isSending && draft.trim().length === 0}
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
