// Progress and the facts of the running print.
import { ProgressBar } from '@heroui/react';
import type { MachineView } from '../api';
import { usePrinterTranslations } from '../i18n';
import { formatDuration, formatGrams, isRunning } from '../shared/format';
import { useClock } from '../shared/useClock';

export function PrintStatus({ view }: { view: MachineView }) {
  const { t, language } = usePrinterTranslations();
  const clock = useClock();
  // What was last heard from an unreachable printer says nothing about now.
  if (!view.online) return null;
  const running = isRunning(view.state);
  const facts: string[] = [];
  if (running && view.progress !== null) facts.push(`${Math.round(view.progress)} %`);
  if (running && view.layer !== null && view.totalLayers)
    facts.push(t('card.layer', { layer: view.layer, total: view.totalLayers }));
  if (view.state === 'printing' && view.remainingSeconds !== null)
    facts.push(
      t('card.done', {
        time: clock(new Date(Date.now() + view.remainingSeconds * 1000)),
        left: formatDuration(view.remainingSeconds),
      }),
    );
  const temperatures = view.temperatures;
  const details = [
    temperatures?.nozzle != null && t('card.nozzle', { value: Math.round(temperatures.nozzle) }),
    temperatures?.bed != null && t('card.bed', { value: Math.round(temperatures.bed) }),
    temperatures?.chamber != null && t('card.chamber', { value: Math.round(temperatures.chamber) }),
    view.usedGrams !== null &&
      t(view.estimated ? 'card.usedAbout' : 'card.used', { grams: formatGrams(view.usedGrams, language) }),
  ].filter(Boolean);

  return (
    <div className="pr:flex pr:flex-col pr:gap-2">
      {running && view.progress !== null && (
        <ProgressBar aria-label={t('card.progress')} value={view.progress} data-cy="printers-progress">
          <ProgressBar.Track>
            <ProgressBar.Fill />
          </ProgressBar.Track>
        </ProgressBar>
      )}
      {facts.length > 0 && <p className="pr:text-sm pr:font-medium">{facts.join(' · ')}</p>}
      {running && details.length > 0 && <p className="pr:text-sm pr:text-muted">{details.join(' · ')}</p>}
    </div>
  );
}
