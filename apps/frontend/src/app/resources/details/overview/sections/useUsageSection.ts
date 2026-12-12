import { useTranslations } from '@attraccess/plugins-frontend-ui';
import type { ResourceSlotContext } from '@attraccess/plugins-frontend-sdk';
import { useOperatingDuration } from '../../../operatingDuration';
import { useOperatingTrackingReadinessFromSummary } from '../../operating-readiness';
import { withAttention } from '../model/attention';
import type { SectionAttentionItem, SectionState } from '../model/types';
import de from '../resourceOverview.de.json';
import en from '../resourceOverview.en.json';
import { formatHoursMinutes } from './formatHoursMinutes';
import { useMonthlyUsage } from './useMonthlyUsage';

export function useUsageSection({ resourceId }: ResourceSlotContext): SectionState {
  const { t } = useTranslations({ en, de });
  const { data: duration } = useOperatingDuration(resourceId, true);
  const readiness = useOperatingTrackingReadinessFromSummary(
    resourceId,
    duration?.operatingDataAvailable === false,
    duration?.operatingDataAvailable,
  );
  const month = useMonthlyUsage(resourceId);

  const attention: SectionAttentionItem[] = [];
  // Tracking is optional: only a source that is set up, but has not reported yet, is worth a look.
  if (readiness === 'waiting') {
    attention.push({
      id: 'tracking',
      severity: 'warning',
      title: t('usage.trackingWaitingTitle'),
      detail: t('usage.trackingDetail'),
      action: { label: t('usage.trackingAction'), href: `/resources/${resourceId}/flows` },
    });
  }

  return withAttention(
    {
      isLoading: month.sessions === undefined && !month.isError,
      summary:
        month.sessions === undefined
          ? undefined
          : {
              value: t(month.sessions === 1 ? 'usage.sessionOne' : 'usage.sessions', { number: month.sessions }),
              hint:
                month.durationMs === undefined
                  ? undefined
                  : t('usage.inUse', { duration: formatHoursMinutes(month.durationMs) }),
            },
      link: { label: t('usage.link'), href: `/resources/${resourceId}/history` },
    },
    attention,
  );
}
