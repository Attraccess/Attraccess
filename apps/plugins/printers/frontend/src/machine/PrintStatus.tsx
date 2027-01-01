// Progress and the facts of the running print.
import { ProgressBar } from '@heroui/react';
import type { MachineView } from '../api';
import { usePrinterTranslations } from '../i18n';
import { formatDuration, formatGrams, isRunning } from '../shared/format';
import { useClock } from '../shared/useClock';

const sentence = (text: string): string => text.charAt(0).toLocaleUpperCase() + text.slice(1);

export function PrintStatus({ view }: { view: MachineView }) {
  const { t, language } = usePrinterTranslations();
  const clock = useClock();
  // What was last heard from an unreachable printer says nothing about now.
  if (!view.online) return null;
  const running = isRunning(view.state);
  const facts: string[] = [];
  if (running && view.layer !== null && view.totalLayers)
    facts.push(t('card.layer', { layer: view.layer, total: view.totalLayers }));
  if (view.state === 'printing' && view.remainingSeconds !== null)
    facts.push(
      t('card.done', {
        time: clock(new Date(Date.now() + view.remainingSeconds * 1000)),
        left: formatDuration(view.remainingSeconds),
      }),
    );
  const { chamber } = view.temperatures ?? { chamber: null };
  const details = [
    chamber != null && t('card.chamber', { value: Math.round(chamber) }),
    view.usedGrams !== null &&
      t(view.estimated ? 'card.usedAbout' : 'card.used', { grams: formatGrams(view.usedGrams, language) }),
  ].filter(Boolean);
  if (!running) return null;

  return (
    <div className="pr:flex pr:flex-col pr:gap-2">
      <div className="pr:flex pr:items-baseline pr:gap-3">
        <span className="pr:min-w-0 pr:flex-1 pr:font-semibold pr:break-all" data-cy="printers-file-name">
          {view.fileName}
        </span>
        {view.progress !== null && (
          <span className="pr:font-semibold pr:tabular-nums">{Math.round(view.progress)} %</span>
        )}
      </div>
      {view.progress !== null && (
        <ProgressBar aria-label={t('card.progress')} value={view.progress} data-cy="printers-progress">
          <ProgressBar.Track>
            <ProgressBar.Fill />
          </ProgressBar.Track>
        </ProgressBar>
      )}
      {facts.length > 0 && <p className="pr:text-sm pr:tabular-nums">{sentence(facts.join(', '))}</p>}
      {details.length > 0 && <p className="pr:text-sm pr:text-muted">{details.join(' · ')}</p>}
    </div>
  );
}
