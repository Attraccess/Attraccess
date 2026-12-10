import { useDateTimeFormatter, useTranslations } from '@attraccess/plugins-frontend-ui';
import type { ResourceSlotContext } from '@attraccess/plugins-frontend-sdk';
import type { ResourceMaintenanceSchedule } from '@attraccess/react-query-client';
import { DUE_SOON_RATIO } from '../../maintenance-hub/scheduleDueSoon';
import { withAttention } from '../model/attention';
import type { SectionState } from '../model/types';
import de from '../resourceOverview.de.json';
import en from '../resourceOverview.en.json';
import { maintenanceAttention } from './maintenanceAttention';
import { useMaintenanceOverview } from './useMaintenanceOverview';

export function useMaintenanceSection({ resourceId }: ResourceSlotContext): SectionState {
  const { t } = useTranslations({ en, de });
  const formatter = useDateTimeFormatter({ showDate: true });
  // With a string fallback the formatter always answers with a string.
  const formatDate = (date: string | Date) => String(formatter(date, ''));
  const overview = useMaintenanceOverview(resourceId);
  const next = overview.upcoming[0];
  const count = overview.requests.length;
  const nextDate = next ? formatDate(next.startTime) : undefined;
  const href = `/resources/${resourceId}/maintenance`;
  // Due schedules (100 %) are attention items; from 85 % the tile turns amber, like the schedule's progress bar.
  const ratioOf = (schedule: ResourceMaintenanceSchedule) => schedule.progress?.ratio ?? 0;
  const [furthest] = [...overview.schedules].sort((a, b) => ratioOf(b) - ratioOf(a));
  const dueSoon = furthest && ratioOf(furthest) >= DUE_SOON_RATIO ? furthest : undefined;

  const value = count
    ? t(count === 1 ? 'maintenance.requestOne' : 'maintenance.requests', { number: count })
    : overview.isRunning
      ? t('maintenance.running')
      : dueSoon
        ? t(ratioOf(dueSoon) >= 1 ? 'maintenance.dueTitle' : 'maintenance.dueSoon', {
            name: dueSoon.name ?? t('maintenance.scheduleUnnamed'),
          })
        : t('maintenance.noRequests');

  const state = withAttention(
    {
      isLoading: overview.isLoading,
      summary: overview.isLoading
        ? undefined
        : {
            value,
            hint: nextDate ? t('maintenance.service', { date: nextDate }) : t('maintenance.noService'),
          },
      link: { label: t('maintenance.link'), href },
      fact: nextDate ? { label: t('facts.service'), value: nextDate } : undefined,
    },
    maintenanceAttention(overview, { t, formatDate, href }),
  );
  if (!dueSoon || !state.summary || state.summary.tone) return state;
  return { ...state, summary: { ...state.summary, tone: 'warning' } };
}
