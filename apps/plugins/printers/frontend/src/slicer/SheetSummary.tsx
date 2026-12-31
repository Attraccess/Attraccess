// What the closed sheet on a phone says: the settings, or what the finished slice takes.
import { keepsProfileStrength } from '../../../shared/slicer/materials';
import type { SliceChoices, SliceStats } from '../../../shared/slicer/types';
import { usePrinterTranslations } from '../i18n';
import { formatDuration, formatGrams } from '../shared/format';
import type { PlateSettings } from './plateSettings';

export function SheetSummary({
  choices,
  settings,
  stats,
}: {
  choices: SliceChoices;
  settings: PlateSettings;
  /** Of the finished slice, while it is looked at. */
  stats: SliceStats | null;
}) {
  const { t, language } = usePrinterTranslations();
  const join = (parts: (string | null | undefined | false)[]) => parts.filter(Boolean).join(' · ');
  const [first, second] = stats
    ? [
        join([
          stats.durationSeconds && formatDuration(stats.durationSeconds),
          stats.grams !== null && formatGrams(stats.grams, language),
        ]),
        stats.layers ? t('slicer.check.layers', { number: stats.layers }) : '',
      ]
    : [
        join([
          choices.process === null ? t(`slicer.quality.${choices.quality}`) : settings.process?.name,
          !keepsProfileStrength(choices) && t(`slicer.strength.${choices.strength}`),
        ]),
        join([
          choices.supports && t('slicer.check.supportsOn'),
          [...new Set(settings.used.map(({ filament }) => filament?.type))].join(', '),
          t(`slicer.value.${settings.plate}`),
        ]),
      ];
  return (
    <>
      <p className="pr:truncate pr:font-medium">{first}</p>
      <p className="pr:truncate pr:text-muted">{second}</p>
    </>
  );
}
