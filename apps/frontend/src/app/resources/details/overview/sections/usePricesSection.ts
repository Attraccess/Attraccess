import { useTranslations } from '@attraccess/plugins-frontend-ui';
import type { ResourceSlotContext } from '@attraccess/plugins-frontend-sdk';
import { useGetResourceMeteringStatus } from '@attraccess/react-query-client';
import { useAuth } from '../../../../../hooks/useAuth';
import { useStartReadiness } from '../../../usage/hooks/useStartReadiness';
import { usePriceSummary } from '../../resourceBillingInfo/usePriceSummary';
import { useResourceBilling } from '../../resourceBillingInfo/useResourceBilling';
import { withAttention } from '../model/attention';
import type { SectionState } from '../model/types';
import de from '../resourceOverview.de.json';
import en from '../resourceOverview.en.json';
import { meteringStatusAttention } from './meteringStatusAttention';

export function usePricesSection({ resourceId }: ResourceSlotContext): SectionState {
  const { t } = useTranslations({ en, de });
  const { hasPermission } = useAuth();
  const billing = useResourceBilling(resourceId);
  const price = usePriceSummary(resourceId);
  // Readable with billing.manage only, like the notices in the Prices drawer.
  const { data: status } = useGetResourceMeteringStatus({ path: { resourceId } }, undefined, {
    enabled: billing.applies && hasPermission('billing.manage'),
    refetchInterval: 15_000,
  });
  // The same query as the Meters section's: a meter it reports as blocked gets no second item here.
  const readiness = useStartReadiness(resourceId);
  if (!billing.applies) return { isEmpty: true };

  return withAttention(
    { summary: { value: price?.short ?? t('prices.free'), hint: price?.meters ?? t('prices.noMeterPrices') } },
    meteringStatusAttention(
      { reasons: readiness?.reasons ?? [], status: status?.meters ?? [], unsettled: status?.unsettled },
      { t, flowsHref: hasPermission('resources.update') ? `/resources/${resourceId}/flows` : undefined },
    ),
  );
}
