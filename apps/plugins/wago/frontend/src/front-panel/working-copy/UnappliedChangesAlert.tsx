import { AlertStatusIcon, Button, ConfirmableButton } from '@attraccess/plugins-frontend-ui';
import { Alert } from '@heroui/react';
import { useRef } from 'react';
import { RemovalDialogMessage, type RemovalDialogMessageHandle } from '../../controllers/RemovalDialogMessage';
import { useWagoTranslations } from '../../i18n';
import type { FrontPanelWorkingCopy } from './useFrontPanel';

interface UnappliedChangesAlertProps {
  panel: Pick<
    FrontPanelWorkingCopy,
    'ready' | 'dirty' | 'busy' | 'applying' | 'pending' | 'conflict' | 'discard' | 'apply'
  >;
}

/** Shown while the working copy differs from the controller's applied configuration. */
export function UnappliedChangesAlert({ panel }: UnappliedChangesAlertProps) {
  const { t } = useWagoTranslations();
  const message = useRef<RemovalDialogMessageHandle>(null);
  if (!panel.ready || !panel.dirty) return null;
  // The open confirmation covers the page's error alert, so a failure is shown inside it as well.
  const discard = async () => {
    message.current?.showError(null);
    try {
      await panel.discard();
    } catch (error) {
      message.current?.showError(t('panel.discardError'));
      throw error;
    }
  };
  return (
    <Alert status="warning" className="wg:flex-col wg:items-stretch wg:sm:flex-row wg:sm:items-start">
      <AlertStatusIcon status="warning" />
      <Alert.Content>
        <Alert.Title>{t('panel.unapplied')}</Alert.Title>
        <Alert.Description>{t('panel.unappliedHint')}</Alert.Description>
      </Alert.Content>
      <div className="wg:flex wg:flex-wrap wg:gap-2">
        <ConfirmableButton
          status="warning"
          label={t('panel.discard')}
          isDisabled={panel.busy || panel.pending}
          onConfirm={discard}
          confirm={{
            title: t('panel.discardConfirmTitle'),
            message: <RemovalDialogMessage ref={message}>{t('panel.discardConfirmMessage')}</RemovalDialogMessage>,
            cancelLabel: t('panel.discardConfirmKeep'),
          }}
        />
        {/* Pending, not disabled, while applying: the button keeps focus, so the apply review returns focus to it. */}
        <Button
          isDisabled={(panel.busy && !panel.applying) || panel.pending || panel.conflict}
          isPending={panel.applying}
          onPress={panel.apply}
        >
          {t('panel.apply')}
        </Button>
      </div>
    </Alert>
  );
}
