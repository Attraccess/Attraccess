import type { ReactNode } from 'react';
import { ModalBody, ModalCloseTrigger, ModalFooter, ModalHeader, ModalHeading } from '@heroui/react';
import { Button, StandardModal, StatusDialog } from '@attraccess/plugins-frontend-ui';
import type { MachineView } from '../../api';
import { usePrinterTranslations } from '../../i18n';
import { canHandle } from './canHandle';
import type { Operate } from './useOperate';

/** The frame of the filament and the movement dialog: refusals, and a word when the printer began to print meanwhile. */
export function OperateDialog({
  title,
  view,
  operate,
  onClose,
  dataCy,
  children,
}: {
  title: string;
  view: MachineView;
  operate: Operate;
  onClose: () => void;
  dataCy: string;
  children: ReactNode;
}) {
  const { t } = usePrinterTranslations();
  return (
    <StandardModal isOpen onOpenChange={(open) => !open && onClose()} size="lg" data-cy={dataCy}>
      <ModalCloseTrigger aria-label={t('common.close')} />
      <ModalHeader>
        <ModalHeading>{title}</ModalHeading>
      </ModalHeader>
      <ModalBody className="pr:flex pr:flex-col pr:gap-5">
        {canHandle(view) ? (
          children
        ) : (
          <p className="pr:text-sm" role="status">
            {t('filament.notNow')}
          </p>
        )}
        <StatusDialog
          isOpen={operate.error !== null}
          onClose={operate.clearError}
          status="error"
          title={t('card.commandFailed')}
        >
          {operate.error}
        </StatusDialog>
      </ModalBody>
      <ModalFooter>
        <Button variant="secondary" onPress={onClose}>
          {t('common.close')}
        </Button>
      </ModalFooter>
    </StandardModal>
  );
}
