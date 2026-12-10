import { useTranslations } from '@attraccess/plugins-frontend-ui';
import type { ResourceSlotContext } from '@attraccess/plugins-frontend-sdk';
import { useOperatingDuration } from '../../../operatingDuration';
import { useOperatingTrackingReadinessFromSummary } from '../../operating-readiness';
import { useAuth } from '../../../../../hooks/useAuth';
import { withAttention } from '../model/attention';
import type { SectionAttentionItem, SectionState } from '../model/types';
import de from '../resourceOverview.de.json';
import en from '../resourceOverview.en.json';
import { formatHoursMinutes } from './formatHoursMinutes';
import { useMonthlyUsage } from './useMonthlyUsage';

const TRACKING_TITLE = {
  missing: 'usage.trackingMissingTitle',
  waiting: 'usage.trackingWaitingTitle',
  unavailable: 'usage.trackingUnavailableTitle',
} as const;

export function useUsageSection({ resourceId }: ResourceSlotContext): SectionState {
  const { t } = useTranslations({ en, de });
  const { hasPermission } = useAuth();
  const canConfigure = hasPermission('resources.update');
  const { data: duration } = useOperatingDuration(resourceId, true);
  const readiness = useOperatingTrackingReadinessFromSummary(
    resourceId,
    duration?.operatingDataAvailable === false,
    duration?.operatingDataAvailable,
  );
  const month = useMonthlyUsage(resourceId);

  const attention: SectionAttentionItem[] = [];
  // `unavailable` means the configuration is unknown. A viewer who may read it only passes through this state.
  if (readiness === 'missing' || readiness === 'waiting' || (readiness === 'unavailable' && !canConfigure)) {
    attention.push({
      id: 'tracking',
      severity: 'warning',
      title: t(TRACKING_TITLE[readiness]),
      detail: t('usage.trackingDetail'),
      action: canConfigure ? { label: t('usage.trackingAction'), href: `/resources/${resourceId}/flows` } : undefined,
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
