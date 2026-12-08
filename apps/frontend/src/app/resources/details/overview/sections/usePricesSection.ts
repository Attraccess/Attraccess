import { useTranslations } from '@attraccess/plugins-frontend-ui';
import type { ResourceSlotContext } from '@attraccess/plugins-frontend-sdk';
import { usePriceSummary } from '../../resourceBillingInfo/usePriceSummary';
import { useResourceBilling } from '../../resourceBillingInfo/useResourceBilling';
import type { SectionState } from '../model/types';
import de from '../resourceOverview.de.json';
import en from '../resourceOverview.en.json';

export function usePricesSection({ resourceId }: ResourceSlotContext): SectionState {
  const { t } = useTranslations({ en, de });
  const billing = useResourceBilling(resourceId);
  const price = usePriceSummary(resourceId);
  if (!billing.applies) return { isEmpty: true };
  return {
    summary: { value: price?.short ?? t('prices.free'), hint: price?.meters ?? t('prices.noMeterPrices') },
  };
}
