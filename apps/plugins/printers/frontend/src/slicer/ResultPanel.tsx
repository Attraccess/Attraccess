// A finished slice: what it takes, what to know, and starting or keeping it.
import { useState, type RefObject } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Card, Checkbox } from '@heroui/react';
import { Button, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { useNavigate } from 'react-router-dom';
import type { JobView, SlicerContext, SliceStats } from '../../../shared/slicer/types';
import { fetchMachineView, PrintersApiError, startPrint, type MachineView } from '../api';
import { usePrinterTranslations } from '../i18n';
import { machineViewKey } from '../machine/PrinterPanel';
import { ColorDot } from '../shared/ColorDot';
import { errorText } from '../shared/errorText';
import { formatDuration, formatGrams, isRunning, localized } from '../shared/format';
import { usePrinterLive } from '../shared/usePrinterLive';
import { filamentName } from './filamentName';
import type { TakePicture } from './PlateView';
import { saveResult } from './slicerApi';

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
  resourceId,
  projectId,
  job,
  stats,
  slots,
  picture,
  onOutdated,
}: {
  printerId: number;
  /** Null for a printer without a resource, which offers no start. */
  resourceId: number | null;
  projectId: number;
  job: JobView;
  stats: SliceStats;
  /** What is loaded, to name the filaments. */
  slots: SlicerContext['slots'];
  picture: RefObject<TakePicture>;
  /** The printer's settings changed since this result was sliced. */
  onOutdated: (reason: string) => void;
}) {
  const { t, language } = usePrinterTranslations();
  const client = useQueryClient();
  const navigate = useNavigate();
  const [bed, setBed] = useState(false);
  const [busy, setBusy] = useState<'save' | 'start' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(job.fileId !== null);
  /** A saved file whose start needs materials to be chosen first. */
  const [unmapped, setUnmapped] = useState<number | null>(null);
  const [interval, setInterval] = useState<number | false>(false);
  const view = useQuery({
    queryKey: machineViewKey(resourceId ?? 0),
    queryFn: () => fetchMachineView(resourceId as number),
    enabled: resourceId !== null,
    refetchInterval: interval,
  });
  const fallback = usePrinterLive(resourceId === null ? undefined : printerId, machineViewKey(resourceId ?? 0));
  if (fallback !== interval) setInterval(fallback);
  const why = resourceId === null ? 'noResource' : view.data ? obstacle(view.data) : null;
  // The start being sent makes the printer busy: the button must not vanish under it.
  const mayStart = busy === 'start' || (!!view.data && why === null);

  const keep = async (): Promise<number> => {
    const image = (await picture.current?.().catch(() => null)) ?? null;
    const { fileId } = await saveResult(printerId, projectId, job.id, image);
    setSaved(true);
    void client.invalidateQueries({ queryKey: ['printers', 'files', printerId] });
    return fileId;
  };

  const run = async (what: 'save' | 'start') => {
    setBusy(what);
    setError(null);
    setUnmapped(null);
    let fileId: number | null = null;
    try {
      fileId = await keep();
      if (what === 'start') {
        await startPrint(printerId, { fileId, plate: 1, bedConfirmed: bed });
        // The resource's page shows the print. Replaced, so "back" does not return to a result already started.
        navigate(`/resources/${resourceId}`, { replace: true });
      }
    } catch (failure) {
      if (failure instanceof PrintersApiError && failure.code === 'job_outdated')
        return onOutdated(errorText(failure, language));
      setError(errorText(failure, language));
      if (failure instanceof PrintersApiError && CHOOSE_MATERIALS.includes(failure.code ?? '')) setUnmapped(fileId);
    } finally {
      setBusy(null);
    }
  };

  const total = [
    stats.durationSeconds ? formatDuration(stats.durationSeconds) : null,
    stats.grams === null ? null : formatGrams(stats.grams, language),
    stats.layers ? t('slicer.check.layers', { number: stats.layers }) : null,
  ].filter(Boolean);

  return (
    <div className="pr:flex pr:flex-col pr:gap-3">
      <Card>
        <Card.Content className="pr:flex pr:flex-col pr:gap-2">
          <p className="pr:text-lg pr:font-semibold">{total.join(' · ')}</p>
          {stats.filaments.length > 1 && (
            <ul className="pr:flex pr:flex-col pr:gap-1 pr:text-sm">
              {stats.filaments.map((filament, index) => (
                <li key={index} className="pr:flex pr:items-center pr:gap-2">
                  <ColorDot color={filament.color} />
                  {filamentName(filament, slots, t)}
                  <span className="pr:text-muted">
                    {filament.grams === null ? '' : formatGrams(filament.grams, language)}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {!!stats.wasteGrams && (
            <p className="pr:text-sm pr:text-muted">
              {t('slicer.check.waste', { grams: formatGrams(stats.wasteGrams, language) })}
            </p>
          )}
        </Card.Content>
      </Card>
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
      {saved && <StatusAlert status="success" title={t('slicer.check.saved')} />}
      <div className="pr:flex pr:flex-wrap pr:gap-2">
        {mayStart && (
          <Button
            variant="primary"
            isDisabled={!bed || busy !== null}
            isPending={busy === 'start'}
            onPress={() => void run('start')}
          >
            {t('dialog.start')}
          </Button>
        )}
        <Button
          variant="secondary"
          isDisabled={busy !== null}
          isPending={busy === 'save'}
          onPress={() => void run('save')}
        >
          {t('slicer.check.save')}
        </Button>
      </div>
    </div>
  );
}
