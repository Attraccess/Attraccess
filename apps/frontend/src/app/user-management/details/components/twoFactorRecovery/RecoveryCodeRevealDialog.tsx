import { ModalBody, ModalFooter, ModalHeader, ModalHeading } from '@heroui/react';
import { Button, StandardModal, useDateTimeFormatter, useTranslations } from '@attraccess/plugins-frontend-ui';
import { useCopyToClipboard } from '../../../../../hooks/useCopyToClipboard';
import en from './en.json';
import de from './de.json';

interface RecoveryCodeRevealDialogProps {
  code: string;
  /** ISO time until which the code can be redeemed. */
  expiresAt: string;
  onClose: () => void;
}

/** Shows the one-time recovery code once. It exists only in the response that issued it. */
export function RecoveryCodeRevealDialog({ code, expiresAt, onClose }: Readonly<RecoveryCodeRevealDialogProps>) {
  const { t } = useTranslations({ en, de });
  const formatDateTime = useDateTimeFormatter();
  const copyToClipboard = useCopyToClipboard({
    title: t('reveal.copyFailed'),
    description: t('reveal.copyFailedDescription'),
  });

  const copy = () => copyToClipboard(code, { title: t('reveal.copied'), description: t('reveal.copiedDescription') });

  return (
    <StandardModal
      isOpen
      backdropProps={{ isDismissable: false, isKeyboardDismissDisabled: true }}
      size="sm"
      data-cy="two-factor-recovery-reveal"
    >
      <ModalHeader>
        <ModalHeading>{t('reveal.title')}</ModalHeading>
      </ModalHeader>
      <ModalBody className="flex flex-col gap-3">
        <p className="text-center font-mono text-3xl tracking-wider" data-cy="two-factor-recovery-code">
          {code}
        </p>
        <p className="text-sm">{t('reveal.text')}</p>
        <p className="text-sm text-default-500">{t('reveal.expires', { date: String(formatDateTime(expiresAt)) })}</p>
      </ModalBody>
      <ModalFooter>
        <Button variant="secondary" onPress={copy} data-cy="two-factor-recovery-copy-button">
          {t('reveal.copy')}
        </Button>
        <Button variant="primary" onPress={onClose} data-cy="two-factor-recovery-reveal-done-button">
          {t('reveal.done')}
        </Button>
      </ModalFooter>
    </StandardModal>
  );
}
