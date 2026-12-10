import { Label, Meter } from '@heroui/react';
import { useNumberFormatter, useTranslations } from '@attraccess/plugins-frontend-ui';
import type { MaintenanceScheduleProgress } from '@attraccess/react-query-client';
import de from './de.json';
import en from './en.json';

interface Props {
  name: string;
  progress: MaintenanceScheduleProgress;
  /** False where the name already stands right above: it then stays for screen readers only. */
  showName?: boolean;
}

/** From this ratio on a schedule counts as due soon. */
const DUE_SOON_RATIO = 0.85;

const VALUE_FORMAT = { maximumFractionDigits: 1 } as const;

function colorOf(ratio: number) {
  if (ratio >= 1) return 'danger';
  return ratio >= DUE_SOON_RATIO ? 'warning' : 'accent';
}

/** How far a maintenance schedule is towards its threshold, e.g. "Lens cleaning · 17 of 20 h". */
export function ScheduleProgressBar({ name, progress, showName = true }: Props) {
  const { t } = useTranslations({ de, en });
  const format = useNumberFormatter(VALUE_FORMAT);
  const { current, threshold, unit, ratio } = progress;
  // Rounded down, so a schedule that is not due yet never reads as if it had reached its threshold.
  const amount = t(`progress.${unit}`, {
    current: format(Math.floor(current * 10) / 10),
    threshold: format(threshold),
  });

  return (
    <Meter
      value={Math.min(Math.max(ratio, 0), 1) * 100}
      valueLabel={amount}
      color={colorOf(ratio)}
      size="sm"
      className="w-full"
    >
      <Label>
        <span className={showName ? undefined : 'sr-only'}>{name} · </span>
        {amount}
      </Label>
      <Meter.Track>
        <Meter.Fill />
      </Meter.Track>
    </Meter>
  );
}
