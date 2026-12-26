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
import { useResourceBilling } from '../../resourceBillingInfo/useResourceBilling';
import { withAttention } from '../model/attention';
import type { SectionState } from '../model/types';
import de from '../resourceOverview.de.json';
import en from '../resourceOverview.en.json';
import { meterAttention } from './meterAttention';
import { meteringStatusAttention } from './meteringStatusAttention';

export function useMetersSection({ resourceId }: ResourceSlotContext): SectionState {
  const { t } = useTranslations({ en, de });
  const format = useMeterValueFormatter();
  const { data: resource } = useGetOneResourceById({ path: { id: resourceId } });
  const { data: meters, isLoading } = useListResourceMeters({ path: { resourceId } }, undefined, {
    refetchInterval: 10_000,
  });
  const readiness = useStartReadiness(resourceId);
  const { hasPermission } = useAuth();
  const billing = useResourceBilling(resourceId);
  // The Prices section reports the metering setup problems; without billing it is hidden, so they come from here.
  const reportsStatus = !billing.applies && hasPermission('billing.manage');
  const { data: status } = useGetResourceMeteringStatus({ path: { resourceId } }, undefined, {
    enabled: reportsStatus,
    refetchInterval: 15_000,
  });
  const flowsHref = `/resources/${resourceId}/flows`;
  const reasons = readiness?.reasons ?? [];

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
            // The total is hidden from viewers who may not see whether the machine is running.
            hint: main && (main.lifetimeValue == null ? main.name : `${main.name} ${format(main.lifetimeValue)}`),
          }
        : undefined,
      link: { label: t('meters.link'), href: flowsHref },
    },
    [
      ...meterAttention(reasons, { t, flowsHref }),
      ...(reportsStatus ? meteringStatusAttention({ reasons, status: status?.meters ?? [] }, { t, flowsHref }) : []),
    ],
  );
}
