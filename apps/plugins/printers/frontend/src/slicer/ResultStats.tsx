// What a finished slice takes: time, material by filament, and what a filament change wastes.
import { Card } from '@heroui/react';
import type { SlicerContext, SliceStats } from '../../../shared/slicer/types';
import { usePrinterTranslations } from '../i18n';
import { ColorDot } from '../shared/ColorDot';
import { formatDuration, formatGrams } from '../shared/format';
import { filamentName } from './filamentName';

export function ResultStats({
  stats,
  slots,
}: {
  stats: SliceStats;
  /** What is loaded, to name the filaments. */
  slots: SlicerContext['slots'];
}) {
  const { t, language } = usePrinterTranslations();
  const total = [
    stats.durationSeconds ? formatDuration(stats.durationSeconds) : null,
    stats.grams === null ? null : formatGrams(stats.grams, language),
    stats.layers ? t('slicer.check.layers', { number: stats.layers }) : null,
  ].filter(Boolean);

  return (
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
  );
}
