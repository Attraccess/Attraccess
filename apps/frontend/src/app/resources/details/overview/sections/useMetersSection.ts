import { useTranslations } from '@attraccess/plugins-frontend-ui';
import type { ResourceSlotContext } from '@attraccess/plugins-frontend-sdk';
import {
  ResourceType,
  useGetOneResourceById,
  useGetResourceMeteringStatus,
  useListResourceMeters,
} from '@attraccess/react-query-client';
import { useAuth } from '../../../../../hooks/useAuth';
import { useMeterValueFormatter } from '../../../../../hooks/useMeterValueFormatter';
import { useStartReadiness } from '../../../usage/hooks/useStartReadiness';
import { withAttention } from '../model/attention';
import type { SectionState } from '../model/types';
import de from '../resourceOverview.de.json';
import en from '../resourceOverview.en.json';
import { meterAttention } from './meterAttention';

export function useMetersSection({ resourceId }: ResourceSlotContext): SectionState {
  const { t } = useTranslations({ en, de });
  const { hasPermission } = useAuth();
  const format = useMeterValueFormatter();
  const { data: resource } = useGetOneResourceById({ path: { id: resourceId } });
  const { data: meters, isLoading } = useListResourceMeters({ path: { resourceId } }, undefined, {
    refetchInterval: 10_000,
  });
  const { data: status } = useGetResourceMeteringStatus({ path: { resourceId } }, undefined, {
    enabled: hasPermission('billing.manage'),
    refetchInterval: 15_000,
  });
  const readiness = useStartReadiness(resourceId);

  const isMachine = resource?.type === ResourceType.MACHINE;
  if (meters && !meters.length && !isMachine) return { isEmpty: true };
  const [main] = meters ?? [];

  return withAttention(
    {
      isLoading,
      summary: meters
        ? {
            value: meters.length
              ? t(meters.length === 1 ? 'meters.countOne' : 'meters.count', { number: meters.length })
              : t('meters.none'),
            hint: main ? `${main.name} ${format(main.lifetimeValue)}` : undefined,
          }
        : undefined,
      link: { label: t('meters.link'), href: `/resources/${resourceId}/flows` },
    },
    meterAttention(
      { meters, reasons: readiness?.reasons ?? [], status: status?.meters ?? [], unsettled: status?.unsettled },
      { t, flowsHref: `/resources/${resourceId}/flows` },
    ),
  );
}
