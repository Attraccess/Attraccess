// A finished slice in the settings panel: what it takes, what it was made with and what to know before printing.
import { useId } from 'react';
import { Button } from '@attraccess/plugins-frontend-ui';
import type { JobView, SliceChoices, SlicerContext, SliceStats } from '../../../shared/slicer/types';
import { keepsProfileStrength } from '../../../shared/slicer/materials';
import { usePrinterTranslations } from '../i18n';
import { localized } from '../shared/format';
import { Note } from './Note';
import { ResultStats } from './ResultStats';

export function ResultPanel({
  job,
  stats,
  slots,
  choices,
  changedCount,
  onChange,
}: {
  job: JobView;
  stats: SliceStats;
  /** What is loaded, to name the filaments. */
  slots: SlicerContext['slots'];
  choices: SliceChoices;
  /** How many of "All settings" are changed. */
  changedCount: number;
  /** Back to the settings. */
  onChange: () => void;
}) {
  const { t, language } = usePrinterTranslations();
  const heading = useId();
  const used = [
    choices.process === null ? t(`slicer.quality.${choices.quality}`) : null,
    stats.process,
    keepsProfileStrength(choices)
      ? null
      : `${t('slicer.choices.strength')}: ${t(`slicer.strength.${choices.strength}`)}`,
    t(choices.supports ? 'slicer.check.supportsOn' : 'slicer.check.supportsOff'),
    stats.plate && t(`slicer.value.${stats.plate}`),
    stats.nozzle !== null && t('dialog.nozzle', { size: stats.nozzle.toLocaleString(language) }),
    changedCount > 0 && t('slicer.check.changedSettings', { number: changedCount }),
  ].filter(Boolean);
  const materials = [...new Set(stats.filaments.flatMap(({ material }) => material ?? []))];
  return (
    <>
      <ResultStats stats={stats} slots={slots} />
      {job.notices.map((notice, index) => (
        <Note key={index} role="alert" status="warning">
          {localized(notice, language)}
        </Note>
      ))}
      <section className="pr:flex pr:flex-col pr:gap-1">
        <div className="pr:flex pr:items-center pr:justify-between pr:gap-2">
          <h2 id={heading} className="pr:text-sm pr:font-medium">
            {t('slicer.check.settingsUsed')}
          </h2>
          <Button size="sm" variant="secondary" aria-describedby={heading} onPress={onChange}>
            {t('slicer.printer.change')}
          </Button>
        </div>
        <ul className="pr:flex pr:flex-col pr:gap-1 pr:text-sm pr:text-muted">
          {[...used, ...materials].map((text) => (
            <li key={String(text)} className="pr:wrap-anywhere">
              {text}
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
