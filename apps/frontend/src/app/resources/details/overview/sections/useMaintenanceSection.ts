import { useDateTimeFormatter, useTranslations } from '@attraccess/plugins-frontend-ui';
import type { ResourceSlotContext } from '@attraccess/plugins-frontend-sdk';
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

  const value = count
    ? t(count === 1 ? 'maintenance.requestOne' : 'maintenance.requests', { number: count })
    : overview.isRunning
      ? t('maintenance.running')
      : t('maintenance.noRequests');

  return withAttention(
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
}
