// The printer of a machine as the person may see it: card on the machine page, compact in the running session.
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Card, Spinner } from '@heroui/react';
import { Button, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { BoxIcon, FileUpIcon, PrinterIcon } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { fetchMachineView } from '../api';
import { usePrinterTranslations } from '../i18n';
import { errorText } from '../shared/errorText';
import { isRunning } from '../shared/format';
import { RefreshNotice } from '../shared/RefreshNotice';
import { StateChip } from '../shared/StateChip';
import { canSlice, fetchSlicer, slicerPath } from '../slicer/slicerApi';
import { usePrinterLive } from '../shared/usePrinterLive';
import { CameraPicture } from './CameraPicture';
import { HandlingButtons } from './handling/HandlingButtons';
import { LoadedMaterials } from './LoadedMaterials';
import { PrintControls } from './PrintControls';
import { PrintFileDialog } from './PrintFileDialog';
import { PrinterNotes } from './PrinterNotes';
import { PrintStatus } from './PrintStatus';
import { SessionHint } from './SessionHint';
import { usePrintDialog } from './usePrintDialog';

export const machineViewKey = (resourceId: number) => ['printers', 'machine', resourceId] as const;

export function PrinterPanel({ resourceId, compact = false }: { resourceId: number; compact?: boolean }) {
  const { t, language } = usePrinterTranslations();
  const client = useQueryClient();
  const dialog = usePrintDialog(resourceId);
  const [interval, setInterval] = useState<number | false>(false);
  const query = useQuery({
    queryKey: machineViewKey(resourceId),
    queryFn: () => fetchMachineView(resourceId),
    refetchInterval: interval,
  });
  const view = query.data;
  const navigate = useNavigate();
  // Null when slicing is not offered to this person for this printer: then nothing of it shows.
  const slicer = useQuery({
    queryKey: ['printers', 'slicer', view?.printerId],
    queryFn: () => fetchSlicer(view?.printerId as number),
    enabled: !!view?.rights.upload,
    retry: false,
  });
  const fallback = usePrinterLive(view?.printerId, machineViewKey(resourceId));
  if (fallback !== interval) setInterval(fallback);

  if (query.isError && view === undefined)
    return <StatusAlert status="danger" title={errorText(query.error, language)} />;
  if (query.isLoading) return <Spinner />;
  if (!view) return null;
  const { rights } = view;
  const running = view.online && isRunning(view.state);
  const reload = () => client.invalidateQueries({ queryKey: machineViewKey(resourceId) });
  const printable =
    !running && view.state !== 'error' && view.online && view.controllable && view.capabilities.includes('start');
  const canPrint = rights.start && printable && !view.starting;
  const camera = rights.camera && view.capabilities.includes('camera') && view.online && !compact;

  const body = (
    <div className="pr:@container pr:flex pr:flex-col pr:gap-3">
      <RefreshNotice error={query.error} />
      <div className="pr:flex pr:flex-col pr:gap-4 pr:@xl:flex-row">
        {camera && (
          <div className="pr:@xl:w-1/2">
            <CameraPicture printerId={view.printerId} />
          </div>
        )}
        <div className="pr:flex pr:min-w-0 pr:flex-1 pr:flex-col pr:gap-3">
          <div className="pr:flex pr:flex-wrap pr:items-center pr:gap-2">
            <StateChip online={view.online} state={view.state} />
            {running && view.fileName && (
              <span className="pr:min-w-0 pr:break-all pr:font-medium" data-cy="printers-file-name">
                {view.fileName}
              </span>
            )}
          </div>
          <PrintStatus view={view} />
          <LoadedMaterials view={view} />
          <PrinterNotes view={view} />
          <div className="pr:flex pr:flex-wrap pr:gap-2">
            <PrintControls view={view} onDone={reload} />
            {rights.start && printable && (
              <Button variant="primary" onPress={dialog.show} isDisabled={view.starting} data-cy="printers-print-file">
                <FileUpIcon className="pr:size-4" /> {t('card.printFile')}
              </Button>
            )}
            <HandlingButtons view={view} onDone={reload} />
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
          </div>
          <SessionHint view={view} />
        </div>
      </div>
      {dialog.isOpen && (rights.start || rights.upload) && (
        <PrintFileDialog
          resourceId={resourceId}
          view={view}
          canPrint={canPrint}
          onClose={dialog.close}
          onStarted={reload}
        />
      )}
    </div>
  );

  if (!compact)
    return (
      <section className="pr:flex pr:flex-col pr:gap-3" data-cy="printers-card">
        <div className="pr:flex pr:min-w-0 pr:items-center pr:gap-2">
          <PrinterIcon className="pr:size-4 pr:shrink-0 pr:text-muted" aria-hidden />
          <h3 className="pr:text-sm pr:font-medium">{t('plugin.kind.name')}</h3>
          <span className="pr:min-w-0 pr:truncate pr:text-sm pr:text-muted">{view.name}</span>
        </div>
        {body}
      </section>
    );
  return (
    <Card data-cy="printers-session-card">
      <Card.Header>
        <Card.Title>{view.name}</Card.Title>
      </Card.Header>
      <Card.Content>{body}</Card.Content>
    </Card>
  );
}
