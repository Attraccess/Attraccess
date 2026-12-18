import { TableDataLoadingIndicator } from '@attraccess/plugins-frontend-ui';
import { useReservationsTranslations } from '../i18n';
import type { TimeSpan } from '../lib/types';
import { LoadError } from '../shared/LoadError';
import { DayTimeline } from './DayTimeline';
import type { ChosenTime } from './useChosenTime';

interface Props {
  chosen: ChosenTime;
  timezone: string;
  /** The selected time. */
  span: TimeSpan | null;
  /** The time the running booking has now. */
  current: TimeSpan;
}

/** The day of a running booking whose end changes: its bar once loaded, else the loader or the load error. */
export function RunningDayTimeline({ chosen, timezone, span, current }: Readonly<Props>) {
  const { t } = useReservationsTranslations();
  if (chosen.error !== undefined) {
    return <LoadError title={t('booking.dayFailed')} error={chosen.error} onRetry={chosen.retry} />;
  }
  if (!chosen.day) return <TableDataLoadingIndicator label={t('common.loading')} />;
  return <DayTimeline day={chosen.day} timezone={timezone} span={span} current={current} />;
}
