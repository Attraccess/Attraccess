// The printer of a machine as the person may see it: card on the machine page, compact in the running session.
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Card, Spinner } from '@heroui/react';
import { Button, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { FileUpIcon } from 'lucide-react';
import { fetchMachineView } from '../api';
import { usePrinterTranslations } from '../i18n';
import { errorText } from '../shared/errorText';
import { isRunning } from '../shared/format';
import { StateChip } from '../shared/StateChip';
import { usePrinterLive } from '../shared/usePrinterLive';
import { CameraPicture } from './CameraPicture';
import { PrintControls } from './PrintControls';
import { PrintFileDialog } from './PrintFileDialog';
import { PrintStatus } from './PrintStatus';

export const machineViewKey = (resourceId: number) => ['printers', 'machine', resourceId] as const;

export function PrinterPanel({ resourceId, compact = false }: { resourceId: number; compact?: boolean }) {
  const { t, language } = usePrinterTranslations();
  const client = useQueryClient();
  const [printing, setPrinting] = useState(false);
  const [interval, setInterval] = useState<number | false>(false);
  const query = useQuery({
    queryKey: machineViewKey(resourceId),
    queryFn: () => fetchMachineView(resourceId),
    refetchInterval: interval,
  });
  const view = query.data;
  const fallback = usePrinterLive(view?.printerId, machineViewKey(resourceId));
  if (fallback !== interval) setInterval(fallback);

  if (query.isError) return <StatusAlert status="danger" title={errorText(query.error, language)} />;
  if (query.isLoading) return <Spinner />;
  if (!view) return null;
  const { rights } = view;
  const running = isRunning(view.state);
  const reload = () => client.invalidateQueries({ queryKey: machineViewKey(resourceId) });
  const loaded = view.materials.filter((slot) => slot.loaded);
  const canPrint =
    !running && view.state !== 'error' && view.online && view.controllable && view.capabilities.includes('start');
  const camera = rights.camera && view.capabilities.includes('camera') && view.online && !compact;

  const body = (
    <div className="pr:@container">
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
          {!running && view.online && loaded.length > 0 && (
            <p className="pr:text-sm pr:text-muted">
              {t('card.loaded', {
                materials: loaded.map((slot) => slot.type ?? t('card.unknownMaterial')).join(', '),
              })}
            </p>
          )}
          {view.faults.map((fault) => (
            <StatusAlert
              key={fault.text}
              status={fault.severity === 'serious' ? 'danger' : 'warning'}
              title={fault.text}
            >
              {fault.url && (
                <a className="pr:underline" href={fault.url} target="_blank" rel="noreferrer noopener">
                  {t('card.faultHelp')}
                </a>
              )}
            </StatusAlert>
          ))}
          {view.online && !view.controllable && rights.control && (
            <p className="pr:text-sm pr:text-muted">{t('card.statusOnly')}</p>
          )}
          <div className="pr:flex pr:flex-wrap pr:gap-2">
            <PrintControls view={view} onDone={reload} />
            {rights.start && canPrint && (
              <Button variant="primary" onPress={() => setPrinting(true)} data-cy="printers-print-file">
                <FileUpIcon className="pr:size-4" /> {t('card.printFile')}
              </Button>
            )}
            {!rights.start && rights.upload && view.capabilities.includes('upload') && (
              <Button variant="secondary" onPress={() => setPrinting(true)} data-cy="printers-my-files">
                <FileUpIcon className="pr:size-4" /> {t('card.myFiles')}
              </Button>
            )}
          </div>
          {!rights.manager && !rights.hasSession && <p className="pr:text-sm pr:text-muted">{t('card.needSession')}</p>}
        </div>
      </div>
      {printing && (
        <PrintFileDialog resourceId={resourceId} view={view} onClose={() => setPrinting(false)} onStarted={reload} />
      )}
    </div>
  );

  if (!compact) return <div data-cy="printers-card">{body}</div>;
  return (
    <Card data-cy="printers-session-card">
      <Card.Header>
        <Card.Title>{view.name}</Card.Title>
      </Card.Header>
      <Card.Content>{body}</Card.Content>
    </Card>
  );
}
