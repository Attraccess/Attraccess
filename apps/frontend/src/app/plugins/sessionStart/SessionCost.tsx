import { useGetBillingBalance } from '@attraccess/react-query-client';
import { useNumberFormatter, useTranslations } from '@attraccess/plugins-frontend-ui';
import { dbCurrencyToUserCurrency } from '@attraccess/shared';
import { useAuth } from '../../../hooks/useAuth';
import { usePriceSummary } from '../../resources/details/resourceBillingInfo/usePriceSummary';
import { useResourceBilling } from '../../resources/details/resourceBillingInfo/useResourceBilling';
import de from './de.json';
import en from './en.json';

/** What a session costs and what the person has; nothing for a resource that is free or not billed. */
export function SessionCost({ resourceId }: Readonly<{ resourceId: number }>) {
  const { t } = useTranslations({ en, de });
  const { user } = useAuth();
  const formatNumber = useNumberFormatter();
  const billing = useResourceBilling(resourceId);
  const price = usePriceSummary(resourceId);
  const { data: balance } = useGetBillingBalance({ path: { userId: user?.id ?? 0 } }, undefined, {
    enabled: !!price && !!user,
  });
  if (!price) return null;

  return (
    <dl
      className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 rounded-lg border border-border bg-surface-secondary p-3 text-sm [&>dd]:text-right [&>dd]:wrap-anywhere"
      data-cy="session-start-cost"
    >
      <dt>{t('price')}</dt>
      <dd>{[price.short, price.meters].filter(Boolean).join(' ')}</dd>
      {balance && (
        <>
          <dt>{t('balance')}</dt>
          <dd>
            {formatNumber(dbCurrencyToUserCurrency(balance.value, billing.minorUnit))} {billing.currency}
          </dd>
        </>
      )}
    </dl>
  );
}
