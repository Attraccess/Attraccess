// A finished slice: what it takes, what to know, and starting it. The result is kept in "My files" by itself.
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Checkbox } from '@heroui/react';
import { Button, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { useNavigate } from 'react-router-dom';
import type { JobView, SlicerContext, SliceStats } from '../../../shared/slicer/types';
import { fetchMachineView, PrintersApiError, startPrint, type MachineView } from '../api';
import { usePrinterTranslations } from '../i18n';
import { machineViewKey } from '../machine/useMachineView';
import { errorText } from '../shared/errorText';
import { isRunning, localized } from '../shared/format';
import { usePrinterLive } from '../shared/usePrinterLive';
import { libraryKey } from './projectCache';
import { ResultStats } from './ResultStats';

/** The print dialog of the resource has a chooser for these. */
const CHOOSE_MATERIALS = ['mapping_needed', 'mixed_spools'];

/** Why this printer cannot be started now, as a key of the translations; null when it can. */
function obstacle(view: MachineView): string | null {
  if (!view.online) return 'offline';
  if (!view.controllable || !view.capabilities.includes('start')) return 'unsupported';
  if (!view.rights.hasSession) return 'session';
  if (!view.rights.start) return 'notAllowed';
  if (view.starting || isRunning(view.state)) return 'busy';
  return view.state === 'error' ? 'fault' : null;
}

export function ResultPanel({
  printerId,
  printerName,
  resourceId,
  job,
  stats,
  slots,
  isOwn,
  onOutdated,
}: {
  printerId: number;
  printerName: string;
  /** Null for a printer without a resource, which offers no start. */
  resourceId: number | null;
  job: JobView;
  stats: SliceStats;
  /** What is loaded, to name the filaments. */
  slots: SlicerContext['slots'];
  /** The file, and with it the result, is in the person's own "My files". */
  isOwn: boolean;
  /** The server has this result no more as it is shown; the reason, unless the panel says it itself. */
  onOutdated: (reason: string | null) => void;
}) {
  const { t, language } = usePrinterTranslations();
  const client = useQueryClient();
  const navigate = useNavigate();
  const [bed, setBed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** A file whose start needs materials to be chosen first. */
  const [unmapped, setUnmapped] = useState<number | null>(null);
  const [interval, setInterval] = useState<number | false>(false);
  const view = useQuery({
    queryKey: machineViewKey(resourceId ?? 0),
    queryFn: () => fetchMachineView(resourceId as number),
    enabled: resourceId !== null,
    refetchInterval: interval,
  });
  /** A result found deleted when it was to be started. */
  const [deleted, setDeleted] = useState<number | null>(null);
  const isGone = job.fileId === null || job.fileId === deleted;
  const fallback = usePrinterLive(resourceId === null ? undefined : printerId, machineViewKey(resourceId ?? 0));
  if (fallback !== interval) setInterval(fallback);
  const why = resourceId === null ? 'noResource' : view.data ? obstacle(view.data) : null;
  // The start being sent makes the printer busy: the button must not vanish under it.
  const mayStart = busy || (!isGone && !!view.data && why === null);

  const start = async (fileId: number) => {
    setBusy(true);
    setError(null);
    setUnmapped(null);
    try {
      await startPrint(printerId, { fileId, plate: 1, bedConfirmed: bed });
      void client.invalidateQueries({ queryKey: libraryKey });
      // The resource's page shows the print. Replaced, so "back" does not return to a result already started.
      navigate(`/resources/${resourceId}`, { replace: true });
    } catch (failure) {
      if (failure instanceof PrintersApiError && failure.code === 'file_outdated')
        return onOutdated(errorText(failure, language));
      if (failure instanceof PrintersApiError && failure.code === 'file_missing') {
        setDeleted(fileId);
        return onOutdated(null);
      }
      setError(errorText(failure, language));
      if (failure instanceof PrintersApiError && CHOOSE_MATERIALS.includes(failure.code ?? '')) setUnmapped(fileId);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="pr:flex pr:flex-col pr:gap-3">
      <ResultStats stats={stats} slots={slots} />
      {job.notices.map((notice, index) => (
        <StatusAlert key={index} role="alert" status="warning" title={localized(notice, language)} />
      ))}
      {mayStart && (
        <Checkbox isSelected={bed} onChange={setBed} data-cy="printers-slicer-bed">
          <Checkbox.Content>
            <Checkbox.Control>
              <Checkbox.Indicator />
            </Checkbox.Control>
            {t('dialog.bed')}
          </Checkbox.Content>
        </Checkbox>
      )}
      {!mayStart && why && <p className="pr:text-sm pr:text-muted">{t(`slicer.check.cannotStart.${why}`)}</p>}
      {view.isError && !view.data && (
        <StatusAlert role="alert" status="danger" title={errorText(view.error, language)} />
      )}
      {error && <StatusAlert role="alert" status="danger" title={error} />}
      {unmapped !== null && (
        <Button
          variant="primary"
          onPress={() =>
            navigate(`/resources/${resourceId}?print=${resourceId}&printFile=${unmapped}`, { replace: true })
          }
        >
          {t('slicer.check.chooseMaterials')}
        </Button>
      )}
      {isGone ? (
        <StatusAlert role="alert" status="warning" title={t('slicer.check.gone')} />
      ) : (
        <StatusAlert
          status="success"
          title={t(isOwn ? 'slicer.check.kept' : 'slicer.check.keptForOwner', { name: printerName })}
        />
      )}
      {mayStart && job.fileId !== null && !isGone && (
        <div>
          <Button
            variant="primary"
            isDisabled={!bed || busy}
            isPending={busy}
            onPress={() => void start(job.fileId as number)}
          >
            {t('dialog.start')}
          </Button>
        </div>
      )}
    </div>
  );
}
