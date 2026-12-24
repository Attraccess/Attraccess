import { useRef } from 'react';
import { ModalBody, ModalFooter, ModalHeader, ModalHeading } from '@heroui/react';
import { TriangleAlert } from 'lucide-react';
import { Button, ConfirmableButton, StandardModal, useTranslations } from '@attraccess/plugins-frontend-ui';
import { ApiError, useMessagingRequestSessionEndHelp } from '@attraccess/react-query-client';
import { getApiErrorCode } from '../../../../utils/apiError';
import { useDeviceFailureText } from '../deviceFailure/useDeviceFailureText';
import type { SessionEndFailure } from './getSessionEndFailure';
import en from './en.json';
import de from './de.json';

function contactProblemKey(error: unknown): 'rateLimited' | 'nobody' | 'failed' {
  if ((error as ApiError).status === 429) return 'rateLimited';
  return getApiErrorCode(error as ApiError) === 'NO_MACHINE_MANAGER' ? 'nobody' : 'failed';
}

export interface EndSessionFailedDialogProps {
  resourceId: number;
  resourceName?: string;
  failure: SessionEndFailure;
  /** Another try failed as well while the dialog was open. */
  isRepeated: boolean;
  /** Another try is running. */
  isPending: boolean;
  /** The managers know about this session already. */
  isContacted: boolean;
  onRetry: () => void;
  onForceEnd: () => Promise<unknown>;
  onContacted: (usageId: number) => void;
  onClose: () => void;
}

/** A device kept the session from ending: says why, and offers another try, the managers and the forced end. */
export function EndSessionFailedDialog(props: Readonly<EndSessionFailedDialogProps>) {
  const { resourceId, resourceName, failure, isRepeated, isPending, isContacted } = props;
  const { onRetry, onForceEnd, onContacted, onClose } = props;
  const { t } = useTranslations({ en, de });
  const { describe } = useDeviceFailureText();
  const { title, description } = describe(failure, 'end');
  // A double click comes before `isPending` renders, and must not send the message twice.
  const isContacting = useRef(false);
  const contact = useMessagingRequestSessionEndHelp(undefined, {
    // Offline, say so at once instead of sending the message some time later.
    networkMode: 'always',
    onSuccess: () => onContacted(failure.usageId),
    onSettled: () => {
      isContacting.current = false;
    },
  });
  const contactManager = () => {
    if (isContacting.current) return;
    isContacting.current = true;
    contact.mutate({ path: { resourceId }, body: { usageId: failure.usageId } });
  };

  return (
    <StandardModal
      isOpen
      onOpenChange={(open) => {
        if (!open && !isPending) onClose();
      }}
      size="lg"
      data-cy="end-session-failed-dialog"
    >
      <ModalHeader>
        <ModalHeading className="flex items-center gap-2 wrap-anywhere">
          <TriangleAlert className="h-5 w-5 shrink-0 text-danger" aria-hidden />
          {resourceName ? t('titleNamed', { machine: resourceName }) : title}
        </ModalHeading>
      </ModalHeader>
      <ModalBody className="space-y-3">
        <div className="space-y-3 wrap-anywhere" role="alert">
          <p>{description}</p>
          {isRepeated && !isPending && <p data-cy="end-session-failed-repeated">{t('repeated')}</p>}
        </div>
        <p className="text-muted">{t('hint')}</p>
        <Button
          variant="secondary"
          isPending={contact.isPending}
          isDisabled={isContacted}
          onPress={contactManager}
          data-cy="end-session-failed-contact"
        >
          {isContacted ? t('contact.sent') : t('contact.button')}
        </Button>
        <p role="status" className="text-sm empty:hidden" data-cy="end-session-failed-contact-result">
          {isContacted ? t('contact.sentHint') : contact.isError && t(`contact.${contactProblemKey(contact.error)}`)}
        </p>
      </ModalBody>
      {/* The actions do not fit in one row on a phone. */}
      <ModalFooter className="flex-wrap">
        <Button variant="tertiary" onPress={onClose} isDisabled={isPending} data-cy="end-session-failed-close">
          {t('close')}
        </Button>
        {failure.canForceEnd && (
          <ConfirmableButton
            label={t('force.button')}
            status="error"
            isDisabled={isPending}
            buttonProps={{ variant: 'danger-soft' }}
            confirm={{
              title: t('force.title'),
              message: t('force.message'),
              confirmLabel: t('force.confirm'),
              cancelLabel: t('force.cancel'),
              'data-cy': 'force-end-session-dialog',
              confirmDataCy: 'force-end-session-confirm',
            }}
            onConfirm={onForceEnd}
            data-cy="end-session-failed-force"
          />
        )}
        <Button variant="primary" isPending={isPending} onPress={onRetry} data-cy="end-session-failed-retry">
          {t('retry')}
        </Button>
      </ModalFooter>
    </StandardModal>
  );
}
