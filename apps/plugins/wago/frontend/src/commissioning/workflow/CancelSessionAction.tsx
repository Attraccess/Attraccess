import { ConfirmableButton } from '@attraccess/plugins-frontend-ui';
import { useRef } from 'react';
import type { CommissioningSession } from '../../api/client';
import { RemovalDialogMessage, type RemovalDialogMessageHandle } from '../../controllers/RemovalDialogMessage';
import { useWagoTranslations } from '../../i18n';

interface CancelSessionActionProps {
  session: CommissioningSession | null;
  isDisabled: boolean;
  /** Revokes the enrollment credential and deletes the session; rejects when that failed. */
  onRemove: (id: number) => Promise<void>;
}

/** Cancels an open commissioning session, or deletes a revoked one, after a confirmation over the drawer. */
export function CancelSessionAction({ session, isDisabled, onRemove }: CancelSessionActionProps) {
  const { t } = useWagoTranslations();
  const message = useRef<RemovalDialogMessageHandle>(null);
  if (!session || session.state === 'completed') return null;
  const revoked = session.state === 'revoked';
  const label = t(revoked ? 'commissioningUI.deleteRecord' : 'commissioningUI.cancel');
  const remove = async () => {
    message.current?.showError(null);
    try {
      await onRemove(session.id);
    } catch (error) {
      message.current?.showError(error instanceof Error ? error.message : t('common.retry'));
      throw error;
    }
  };
  return (
    <ConfirmableButton
      label={label}
      status="error"
      isDisabled={isDisabled}
      onConfirm={remove}
      buttonProps={{ variant: 'secondary' }}
      data-cy="wago-commissioning-cancel"
      confirm={{
        title: label,
        message: (
          <RemovalDialogMessage ref={message}>
            {t(revoked ? 'commissioningUI.deleteRecordDescription' : 'commissioningUI.cancelDescription')}
          </RemovalDialogMessage>
        ),
        confirmLabel: t(revoked ? 'commissioningUI.deleteRecord' : 'commissioningUI.confirmCancel'),
        cancelLabel: t(revoked ? 'commissioningUI.keepRecord' : 'commissioningUI.keep'),
        'data-cy': 'wago-commissioning-cancel-dialog',
      }}
    />
  );
}
