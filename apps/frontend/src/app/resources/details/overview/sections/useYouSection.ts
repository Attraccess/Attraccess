import { useDateTimeFormatter, useNumberFormatter, useTranslations } from '@attraccess/plugins-frontend-ui';
import type { ResourceSlotContext } from '@attraccess/plugins-frontend-sdk';
import { useGetBillingBalance } from '@attraccess/react-query-client';
import { dbCurrencyToUserCurrency } from '@attraccess/shared';
import { useAuth } from '../../../../../hooks/useAuth';
import { useResourceBilling } from '../../resourceBillingInfo/useResourceBilling';
import type { SectionState } from '../model/types';
import { useRecentSessions } from '../useRecentSessions';
import de from '../resourceOverview.de.json';
import en from '../resourceOverview.en.json';

export function useYouSection({ resourceId }: ResourceSlotContext): SectionState {
  const { t } = useTranslations({ en, de });
  const { user } = useAuth();
  const formatNumber = useNumberFormatter();
  const formatDateTime = useDateTimeFormatter({ showDate: true, showTime: true });
  const billing = useResourceBilling(resourceId);
  const showBalance = billing.applies && !!billing.currency && !billing.isFree;

  const { data: balance } = useGetBillingBalance({ path: { userId: user?.id ?? 0 } }, undefined, {
    enabled: showBalance && !!user?.id,
  });
  // The same query as the recent sessions in the body, so the page asks once.
  const { data: history, isLoading } = useRecentSessions(resourceId);

  const total = history?.total ?? 0;
  const last = history?.data[0]?.startTime;
  const value =
    showBalance && balance
      ? t('you.balance', {
          amount: `${formatNumber(dbCurrencyToUserCurrency(balance.value, billing.minorUnit))} ${billing.currency}`,
        })
      : t(total === 1 ? 'you.sessionOne' : 'you.sessions', { number: total });

  return {
    isLoading,
    summary: history
      ? { value, hint: last ? t('you.last', { date: formatDateTime(last, '') }) : t('you.never') }
      : undefined,
    link: { label: t('you.link'), href: `/resources/${resourceId}/history` },
  };
}
