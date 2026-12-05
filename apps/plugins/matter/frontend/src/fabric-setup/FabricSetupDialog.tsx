import { Button, StandardModal, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { ModalBody, ModalFooter, ModalHeader, ModalHeading, Spinner } from '@heroui/react';
import { useEffect, useState } from 'react';
import {
  acknowledgeRecoveryKey,
  createFabric,
  getFabricStatus,
  type FabricBackupStatus,
  type RecoveryKeyReveal,
} from '../fabric-backup/api';
import { fabricErrorKey } from '../fabric-backup/errors';
import { RecoveryKeyModal } from '../fabric-backup/RecoveryKeyModal';
import { RestoreWizard } from '../fabric-backup/RestoreWizard';
import { TermExplanation } from '../glossary/TermExplanation';
import { useMatterTranslations } from '../i18n';
import { useMatterErrorText } from '../useMatterErrorText';
import { FabricSetupChoice } from './FabricSetupChoice';

type Props = Readonly<{
  onClose: () => void;
  /** The status a create, restore or key acknowledgement returned, for the opener to adopt at once. */
  onSettled: (status: FabricBackupStatus) => void;
}>;

type Step = 'choose' | 'confirm' | 'restore';

/**
 * The guided fabric setup (ATT-1464) and the only place a new fabric is created from: explain, choose new or restore,
 * confirm, then the recovery key, which cannot be dismissed until the administrator confirms it is saved. Opening or
 * closing the dialog creates nothing; `POST /fabric/create` is sent only by the confirmation's "Create". It loads a
 * fresh fabric status when it opens, so its options follow the backend's `actions`, never a stale page state.
 */
export function FabricSetupDialog({ onClose, onSettled }: Props) {
  const { t } = useMatterTranslations();
  const errorText = useMatterErrorText();
  const [status, setStatus] = useState<FabricBackupStatus | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [step, setStep] = useState<Step>('choose');
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reveal, setReveal] = useState<RecoveryKeyReveal | null>(null);
  const [restored, setRestored] = useState(false);
  /** Bumped to load the status again, e.g. after a cancelled or failed restore changed what is possible. */
  const [loads, setLoads] = useState(0);

  useEffect(() => {
    let live = true;
    getFabricStatus().then(
      (next) => live && setStatus(next),
      (caught: unknown) => live && setLoadError(errorText(caught, fabricErrorKey)),
    );
    return () => {
      live = false;
    };
  }, [errorText, loads]);

  const create = async () => {
    setCreating(true);
    setError(null);
    try {
      const result = await createFabric();
      onSettled(result.status);
      // No key when one existed already: nothing new to save.
      if (result.recoveryKey) setReveal(result.recoveryKey);
      else onClose();
    } catch (caught) {
      setError(errorText(caught, fabricErrorKey));
    } finally {
      setCreating(false);
    }
  };

  if (reveal) {
    return (
      <RecoveryKeyModal
        reveal={reveal}
        onAcknowledge={async (keyId) => onSettled(await acknowledgeRecoveryKey(keyId))}
        onDone={onClose}
      />
    );
  }
  if (step === 'restore' && status) {
    // Cancelling the wizard goes back to the choice; after a restore it closes the whole setup.
    return (
      <RestoreWizard
        stored={status.backups.stored}
        onClose={() => {
          if (restored) return onClose();
          setStatus(null);
          setLoadError(null);
          setStep('choose');
          setLoads((n) => n + 1);
        }}
        onRestored={(next) => {
          setRestored(true);
          onSettled(next);
        }}
      />
    );
  }

  let body: React.ReactNode = <Spinner aria-label={t('fabricSetup.dialog.loading')} />;
  if (loadError) {
    body = (
      <StatusAlert status="danger" title={t('fabric.loadError')}>
        {loadError}
      </StatusAlert>
    );
  } else if (status && step === 'confirm') {
    body = (
      <div className="mt:flex mt:flex-col mt:gap-3" data-cy="matter-fabric-setup-confirm">
        <p className="mt:font-medium">{t('fabricSetup.dialog.confirmTitle')}</p>
        <p className="mt:text-sm">{t('fabricSetup.dialog.confirmText')}</p>
      </div>
    );
  } else if (status) {
    body = <FabricSetupChoice status={status} onNew={() => setStep('confirm')} onRestore={() => setStep('restore')} />;
  }

  return (
    <StandardModal
      isOpen
      data-cy="matter-fabric-setup-dialog"
      onOpenChange={(open) => !open && !creating && onClose()}
      size="lg"
      backdropProps={{ isDismissable: !creating, isKeyboardDismissDisabled: creating }}
    >
      <ModalHeader>
        <ModalHeading>{t('fabricSetup.dialog.title')}</ModalHeading>
      </ModalHeader>
      <ModalBody className="mt:flex mt:flex-col mt:gap-4">
        <div className="mt:flex mt:flex-col mt:gap-2 mt:text-sm" data-cy="matter-fabric-setup-explain">
          <TermExplanation term="fabric" />
          <p>{t('fabricSetup.dialog.explain')}</p>
          <p>{t('fabricSetup.dialog.explainBackup')}</p>
        </div>
        {body}
        {error && (
          <StatusAlert status="danger" title={t('fabric.createError')} data-cy="matter-fabric-setup-error">
            {error}
          </StatusAlert>
        )}
      </ModalBody>
      <ModalFooter>
        {step === 'confirm' ? (
          <>
            <Button variant="tertiary" isDisabled={creating} onPress={() => setStep('choose')}>
              {t('fabricSetup.dialog.back')}
            </Button>
            <Button isPending={creating} onPress={() => void create()} data-cy="matter-fabric-setup-create">
              {t('fabricSetup.dialog.create')}
            </Button>
          </>
        ) : (
          <Button variant="tertiary" onPress={onClose} data-cy="matter-fabric-setup-cancel">
            {t('fabricSetup.dialog.cancel')}
          </Button>
        )}
      </ModalFooter>
    </StandardModal>
  );
}
