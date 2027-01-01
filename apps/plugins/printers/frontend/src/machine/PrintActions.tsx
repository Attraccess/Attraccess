// Print a file, prepare one or slice a model, with the dialog for the files.
import { useQuery } from '@tanstack/react-query';
import { Button } from '@attraccess/plugins-frontend-ui';
import { BoxIcon, FileUpIcon } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import type { MachineView } from '../api';
import { usePrinterTranslations } from '../i18n';
import { isRunning } from '../shared/format';
import { canSlice, fetchSlicer, slicerPath } from '../slicer/slicerApi';
import { PrintFileDialog } from './PrintFileDialog';
import { usePrintDialog } from './usePrintDialog';
import { isChanging } from '../../../shared/machine/canHandle';

export function PrintActions({
  resourceId,
  view,
  onDone,
}: {
  resourceId: number;
  view: MachineView;
  onDone: () => unknown;
}) {
  const { t } = usePrinterTranslations();
  const dialog = usePrintDialog(resourceId);
  const navigate = useNavigate();
  const { rights } = view;
  // Null when slicing is not offered to this person for this printer: then nothing of it shows.
  const slicer = useQuery({
    queryKey: ['printers', 'slicer', view.printerId],
    queryFn: () => fetchSlicer(view.printerId),
    enabled: rights.upload,
    retry: false,
  });
  const printable =
    view.online &&
    view.controllable &&
    !isRunning(view.state) &&
    view.state !== 'error' &&
    view.capabilities.includes('start');
  const canPrint = rights.start && printable && !view.starting && !isChanging(view);
  return (
    <>
      {rights.start && printable && !isChanging(view) && (
        <Button
          variant="primary"
          onPress={dialog.show}
          isDisabled={view.starting !== null}
          data-cy="printers-print-file"
        >
          <FileUpIcon className="pr:size-4" /> {t('card.printFile')}
        </Button>
      )}
      {canSlice(slicer.data) && (
        <Button
          variant="secondary"
          onPress={() => navigate(slicerPath(undefined, view.printerId, resourceId))}
          data-cy="printers-slice-model"
        >
          <BoxIcon className="pr:size-4" /> {t('card.sliceModel')}
        </Button>
      )}
      {/* Files can be prepared whenever none can be started, whatever the printer is doing. */}
      {rights.upload && !canPrint && (
        <Button variant="secondary" onPress={dialog.show} data-cy="printers-my-files">
          <FileUpIcon className="pr:size-4" /> {t('card.myFiles')}
        </Button>
      )}
      {dialog.isOpen && (rights.start || rights.upload) && (
        <PrintFileDialog
          resourceId={resourceId}
          view={view}
          canPrint={canPrint}
          onClose={dialog.close}
          onStarted={onDone}
        />
      )}
    </>
  );
}
