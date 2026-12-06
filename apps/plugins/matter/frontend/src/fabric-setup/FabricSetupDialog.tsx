import { Button, StandardModal, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { ModalBody, ModalFooter, ModalHeader, ModalHeading } from '@heroui/react';
import { useState } from 'react';
import { createFabric, type FabricStatus } from '../fabric/api';
import { UninstallWarning } from '../fabric/UninstallWarning';
import { TermExplanation } from '../glossary/TermExplanation';
import { useMatterTranslations } from '../i18n';
import { useMatterErrorText } from '../useMatterErrorText';

type Props = Readonly<{
  onClose: () => void;
  /** The status creating the fabric returned, for the opener to adopt at once. */
  onSettled: (status: FabricStatus) => void;
}>;

/**
 * The guided fabric setup (ATT-1464) and the only place a fabric is created from: explain, then confirm. Opening or
 * closing the dialog creates nothing; `POST /fabric/create` is sent only by "Create".
 */
export function FabricSetupDialog({ onClose, onSettled }: Props) {
  const { t } = useMatterTranslations();
  const errorText = useMatterErrorText();
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const create = async () => {
    setCreating(true);
    setError(null);
    try {
      onSettled(await createFabric());
      onClose();
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setCreating(false);
    }
  };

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
          <p>{t('fabric.backupHint')}</p>
        </div>
        <UninstallWarning dataCy="matter-fabric-setup-uninstall-warning" />
        {error && (
          <StatusAlert status="danger" title={t('fabric.createError')} data-cy="matter-fabric-setup-error">
            {error}
          </StatusAlert>
        )}
      </ModalBody>
      <ModalFooter>
        <Button variant="tertiary" isDisabled={creating} onPress={onClose} data-cy="matter-fabric-setup-cancel">
          {t('fabricSetup.dialog.cancel')}
        </Button>
        <Button isPending={creating} onPress={() => void create()} data-cy="matter-fabric-setup-create">
          {t('fabricSetup.dialog.create')}
        </Button>
      </ModalFooter>
    </StandardModal>
  );
}
