// A finished slice: what it takes, what to know, and starting or keeping it.
import { useState, type RefObject } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Card, Checkbox, Label } from '@heroui/react';
import { Button, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { useNavigate } from 'react-router-dom';
import type { JobView, SliceStats } from '../../../shared/slicer/types';
import { fetchMachineView, startPrint } from '../api';
import { usePrinterTranslations } from '../i18n';
import { machineViewKey } from '../machine/PrinterPanel';
import { ColorDot } from '../shared/ColorDot';
import { errorText } from '../shared/errorText';
import { formatDuration, formatGrams, isRunning, localized } from '../shared/format';
import type { TakePicture } from './PlateView';
import { saveResult } from './slicerApi';

export function ResultPanel({
  printerId,
  resourceId,
  projectId,
  job,
  stats,
  picture,
}: {
  printerId: number;
  /** Null for a printer without a machine, which offers no start. */
  resourceId: number | null;
  projectId: number;
  job: JobView;
  stats: SliceStats;
  picture: RefObject<TakePicture>;
}) {
  const { t, language } = usePrinterTranslations();
  const client = useQueryClient();
  const navigate = useNavigate();
  const [bed, setBed] = useState(false);
  const [busy, setBusy] = useState<'save' | 'start' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(job.fileId !== null);
  const view = useQuery({
    queryKey: machineViewKey(resourceId ?? 0),
    queryFn: () => fetchMachineView(resourceId as number),
    enabled: resourceId !== null,
  });
  const printer = view.data;
  const mayStart =
    !!printer?.rights.start &&
    printer.online &&
    printer.controllable &&
    printer.capabilities.includes('start') &&
    !isRunning(printer.state) &&
    printer.state !== 'error';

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
    try {
      const fileId = await keep();
      if (what === 'start') {
        await startPrint(printerId, { fileId, plate: 1, bedConfirmed: bed });
        navigate(-1);
      }
    } catch (failure) {
      setError(errorText(failure, language));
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
                  {filament.type}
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
        <StatusAlert key={index} status="warning" title={localized(notice, language)} />
      ))}
      {mayStart ? (
        <Checkbox isSelected={bed} onChange={setBed} data-cy="printers-slicer-bed">
          <Checkbox.Control>
            <Checkbox.Indicator />
          </Checkbox.Control>
          <Checkbox.Content>
            <Label>{t('dialog.bed')}</Label>
          </Checkbox.Content>
        </Checkbox>
      ) : (
        <p className="pr:text-sm pr:text-muted">{t('slicer.check.cannotStart')}</p>
      )}
      {error && <StatusAlert status="danger" title={error} />}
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
