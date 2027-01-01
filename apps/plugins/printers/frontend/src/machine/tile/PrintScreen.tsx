// The print: camera, progress and what to do with it.
import { useState } from 'react';
import { ModalBody, ModalCloseTrigger, ModalHeader, ModalHeading } from '@heroui/react';
import { Button, StandardModal } from '@attraccess/plugins-frontend-ui';
import { Maximize2Icon } from 'lucide-react';
import type { MachineView } from '../../api';
import { usePrinterTranslations } from '../../i18n';
import { CameraPicture } from '../CameraPicture';
import { PrintActions } from '../PrintActions';
import { PrintControls } from '../PrintControls';
import { PrinterNotes } from '../PrinterNotes';
import { PrintStatus } from '../PrintStatus';
import { SessionHint } from '../SessionHint';
import { isChanging, isFree } from '../../../../shared/machine/canHandle';

export function PrintScreen({
  resourceId,
  view,
  isShown,
  onDone,
}: {
  resourceId: number;
  view: MachineView;
  isShown: boolean;
  onDone: () => unknown;
}) {
  const { t } = usePrinterTranslations();
  const [isLarge, setIsLarge] = useState(false);
  const camera = view.rights.camera && view.capabilities.includes('camera') && view.online;
  return (
    <div className="pr:flex pr:flex-col pr:gap-3">
      {camera && (
        <CameraPicture printerId={view.printerId} isPaused={!isShown || isLarge}>
          <Button
            isIconOnly
            variant="secondary"
            size="sm"
            className="pr:absolute pr:right-2 pr:bottom-2"
            aria-label={t('card.cameraLarge')}
            onPress={() => setIsLarge(true)}
            data-cy="printers-camera-large"
          >
            <Maximize2Icon className="pr:size-4" />
          </Button>
        </CameraPicture>
      )}
      <PrintStatus view={view} />
      <PrinterNotes view={view} />
      {view.online && isChanging(view) && (isFree(view) || view.filament.problem) && (
        <p className="pr:text-sm pr:text-muted">
          {t(view.filament.problem ? 'card.filamentNeedsHelp' : 'card.busyWithFilament')}
        </p>
      )}
      <div className="pr:flex pr:flex-wrap pr:gap-2 pr:empty:hidden">
        <PrintControls view={view} onDone={onDone} />
        <PrintActions resourceId={resourceId} view={view} onDone={onDone} />
      </div>
      <SessionHint view={view} />
      {camera && (
        <StandardModal isOpen={isLarge} onOpenChange={setIsLarge} size="cover" data-cy="printers-camera-dialog">
          <ModalCloseTrigger aria-label={t('common.close')} />
          <ModalHeader>
            <ModalHeading>{view.name}</ModalHeading>
          </ModalHeader>
          <ModalBody>
            <CameraPicture printerId={view.printerId} />
          </ModalBody>
        </StandardModal>
      )}
    </div>
  );
}
