import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { UsageStatisticsDto, UserSummaryDto } from '@attraccess/react-query-client';
import { formatUserDisplayName } from '@attraccess/shared';
import { useMemo } from 'react';
import de from './de.json';
import en from './en.json';

/**
 * How members are named. With hidden names everybody gets a number, given in the order of the hours ranking, that is
 * the same in every table.
 */
export function useMemberName(statistics: UsageStatisticsDto | undefined, hideNames: boolean) {
  const { t } = useTranslations({ de, en });

  return useMemo(() => {
    if (!hideNames) return (user: UserSummaryDto) => formatUserDisplayName(user);
    const ids = new Set<number>();
    [statistics?.members, statistics?.helpers, statistics?.longestSessions].forEach((rows) =>
      rows?.forEach(({ user }) => ids.add(user.id)),
    );
    const numbers = new Map([...ids].map((id, index) => [id, index + 1]));
    return (user: UserSummaryDto) => t('anonymousMember', { number: numbers.get(user.id) ?? 0 });
  }, [hideNames, statistics, t]);
}
