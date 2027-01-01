import { getLocalTimeZone } from '@internationalized/date';
import type { DashboardWidgetRenderProps } from '@attraccess/plugins-frontend-sdk';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { useGetUsageOverview } from '@attraccess/react-query-client';
import { UsageOverview } from './UsageOverview';
import { USAGE_REFRESH_INTERVAL_MS } from './usageRefresh';
import { WidgetError, WidgetLoading } from './widgetParts';
import de from './de.json';
import en from './en.json';

/** The usage of all members today and this year, without names. For people who may see the statistics. */
export function TotalUsageWidget({ size, isPreview }: Readonly<DashboardWidgetRenderProps>) {
  const { t } = useTranslations({ en, de });
  const { data, isPending } = useGetUsageOverview({ query: { timeZone: getLocalTimeZone() } }, undefined, {
    refetchInterval: isPreview ? false : USAGE_REFRESH_INTERVAL_MS,
  });

  if (isPending) return <WidgetLoading />;
  if (!data) return <WidgetError title={t('loadError')} />;
  return <UsageOverview overview={data} size={size} showMembers />;
}
