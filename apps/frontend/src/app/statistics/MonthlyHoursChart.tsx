import { EmptyState, useDateTimeLocale, useNumberFormatter, useTranslations } from '@attraccess/plugins-frontend-ui';
import { MonthlyUsageStatisticsDto } from '@attraccess/react-query-client';
import { useMemo } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { TooltipContentProps } from 'recharts/types/component/Tooltip';
import { CHART_COLORS, TOOLTIP_CONTAINER_CLASS, TOOLTIP_LABEL_CLASS } from '../../utils/chartStyles';
import { MINUTES_PER_HOUR } from '../../utils/hours';
import { useHours } from '../../hooks/useHours';
import de from './de.json';
import en from './en.json';

export function MonthlyHoursChart({ months }: Readonly<{ months: MonthlyUsageStatisticsDto[] }>) {
  const { t } = useTranslations({ de, en });
  const formatHours = useHours();
  const formatNumber = useNumberFormatter();
  const locale = useDateTimeLocale();
  const data = useMemo(() => {
    const format = new Intl.DateTimeFormat(locale, { month: 'short', year: 'numeric', timeZone: 'UTC' });
    return months.map((entry) => ({
      ...entry,
      label: format.format(new Date(`${entry.month}-01T00:00:00Z`)),
      hours: entry.minutes / MINUTES_PER_HOUR,
    }));
  }, [months, locale]);

  if (months.every((entry) => entry.sessions === 0)) return <EmptyState message={t('empty')} />;

  const renderTooltip = ({ active, payload }: TooltipContentProps) => {
    const entry = payload?.[0]?.payload as (typeof data)[number] | undefined;
    if (!active || !entry) return null;
    return (
      <div className={TOOLTIP_CONTAINER_CLASS}>
        <p className={TOOLTIP_LABEL_CLASS}>{entry.label}</p>
        <p className="font-semibold">{formatHours(entry.minutes)}</p>
        <p className="text-sm text-muted">
          {t('sessionCount', { count: entry.sessions, formattedCount: formatNumber(entry.sessions) })}
        </p>
      </div>
    );
  };

  return (
    // Not an image: the chart inside takes the focus and announces the month the arrow keys reach.
    <div className="h-64" role="figure" aria-label={t('months.title')}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data}>
          <CartesianGrid stroke="var(--border)" vertical={false} />
          <XAxis dataKey="label" stroke="var(--muted)" tickLine={false} minTickGap={12} />
          <YAxis
            stroke="var(--muted)"
            tickLine={false}
            axisLine={false}
            width={48}
            tickFormatter={(hours: number) => `${formatNumber(hours)}\u00a0h`}
          />
          <Tooltip content={renderTooltip} cursor={{ fill: 'var(--surface-secondary)', stroke: 'none' }} />
          <Bar dataKey="hours" fill={CHART_COLORS.personHours.base} radius={[4, 4, 0, 0]} maxBarSize={40} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
