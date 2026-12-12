import { Checkbox, ModalBody, ModalFooter, ModalHeader, ModalHeading } from '@heroui/react';
import { Button, StandardModal, useTranslations } from '@attraccess/plugins-frontend-ui';
import { useState } from 'react';
import { useCopyToClipboard } from '../../../hooks/useCopyToClipboard';
import { triggerDownload } from '../../../utils/download';
import en from './en.json';
import de from './de.json';

interface RecoveryCodesDialogProps {
  /** The codes to show; they are shown only once, so the dialog cannot be closed before the user confirms. */
  codes: string[];
  onConfirmed: () => void;
}

/** Shows freshly generated recovery codes once, with copy and download, and closes only after "I saved these codes". */
export function RecoveryCodesDialog({ codes, onConfirmed }: Readonly<RecoveryCodesDialogProps>) {
  const { t } = useTranslations({ en, de });
  const [saved, setSaved] = useState(false);
  const copyToClipboard = useCopyToClipboard({
    title: t('codesDialog.copyFailed'),
    description: t('codesDialog.copyFailedDescription'),
  });

  const copy = () =>
    copyToClipboard(codes.join('\n'), {
      title: t('codesDialog.copied'),
      description: t('codesDialog.copiedDescription'),
    });

  const download = () =>
    triggerDownload(
      `${t('codesDialog.downloadHeader')}\n\n${codes.join('\n')}\n`,
      t('codesDialog.downloadFileName'),
      'text/plain',
    );

  return (
    <StandardModal
      isOpen
      backdropProps={{ isDismissable: false, isKeyboardDismissDisabled: true }}
      size="md"
      data-cy="recovery-codes-dialog"
    >
      <ModalHeader>
        <ModalHeading>{t('codesDialog.title')}</ModalHeading>
      </ModalHeader>
      <ModalBody className="flex flex-col gap-4">
        <p className="text-sm text-default-500">{t('codesDialog.description')}</p>
        <ul className="grid grid-cols-2 gap-2 font-mono text-sm" data-cy="recovery-codes-list">
          {codes.map((code) => (
            <li key={code}>{code}</li>
          ))}
        </ul>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onPress={copy} data-cy="recovery-codes-copy-button">
            {t('codesDialog.copy')}
          </Button>
          <Button variant="secondary" onPress={download} data-cy="recovery-codes-download-button">
            {t('codesDialog.download')}
          </Button>
        </div>
        <p className="text-xs text-default-400" data-cy="recovery-codes-passkey-hint">
          {t('codesDialog.passkeyHint')}
        </p>
        <Checkbox isSelected={saved} onChange={setSaved} data-cy="recovery-codes-saved-checkbox">
          <Checkbox.Content>
            <Checkbox.Control>
              <Checkbox.Indicator />
            </Checkbox.Control>
            {t('codesDialog.confirm')}
          </Checkbox.Content>
        </Checkbox>
      </ModalBody>
      <ModalFooter>
        <Button variant="primary" isDisabled={!saved} onPress={onConfirmed} data-cy="recovery-codes-done-button">
          {t('codesDialog.done')}
        </Button>
      </ModalFooter>
    </StandardModal>
  );
}
