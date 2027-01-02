import { Card, Skeleton } from '@heroui/react';
import {
  DataTableLoadError,
  useDataTableQuery,
  useTranslations,
  useNumberFormatter,
} from '@attraccess/plugins-frontend-ui';
import { ActivityIcon, CircleDollarSignIcon, Clock3Icon, UsersIcon } from 'lucide-react';
import { useGetProjectUsageStats } from '@attraccess/react-query-client';
import { dbCurrencyToUserCurrency } from '@attraccess/shared';
import en from './en.json';
import de from './de.json';
import { HOURS_FORMAT, MINUTES_PER_HOUR } from '../../../../../utils/hours';
import { useModuleLicense } from '../../../../../components/licenseRefusal/useModuleLicense';

type ProjectSummaryCardsProps = {
  projectId: number;
};

const IconWrapper = ({ children }: { children: React.ReactNode }) => (
  <div className="rounded-full bg-primary-50 dark:bg-primary-900 p-2 text-primary">{children}</div>
);

export function ProjectSummaryCards({ projectId }: ProjectSummaryCardsProps) {
  const { t } = useTranslations({ en, de });
  const hasBilling = useModuleLicense('billing').status === 'licensed';
  const formatNumber = useNumberFormatter();
  const formatHours = useNumberFormatter(HOURS_FORMAT);
  const statsQuery = useGetProjectUsageStats({ path: { id: projectId } });
  const { data } = statsQuery;
  const { isLoading, error } = useDataTableQuery(statsQuery, {
    errorMessage: { title: t('summary.loadError') },
    resetKey: projectId,
  });
  const summary = data?.summary;

  const cards = [
    {
      key: 'sessions',
      title: t('summary.sessions.title'),
      description: t('summary.sessions.description'),
      value: summary ? formatNumber(summary.totalSessions ?? 0) : undefined,
      icon: <ActivityIcon className="size-5" />,
    },
    {
      key: 'personHours',
      title: t('summary.personHours.title'),
      description: t('summary.personHours.description'),
      value: summary ? formatHours((summary.totalMinutes ?? 0) / MINUTES_PER_HOUR) : undefined,
      icon: <UsersIcon className="size-5" />,
    },
    {
      key: 'machineHours',
      title: t('summary.machineHours.title'),
      description: t('summary.machineHours.description'),
      value: summary ? formatHours((summary.totalMachineMinutes ?? 0) / MINUTES_PER_HOUR) : undefined,
      icon: <Clock3Icon className="size-5" />,
    },
    {
      key: 'spend',
      title: t('summary.spend.title'),
      description: t('summary.spend.description'),
      value: summary
        ? `${summary.currency} ${formatNumber(dbCurrencyToUserCurrency(summary.totalSpend ?? 0, summary.minorUnit))}`
        : undefined,
      icon: <CircleDollarSignIcon className="size-5" />,
    },
  ].filter((card) => hasBilling || card.key !== 'spend');

  if (error) {
    return (
      <Card>
        <Card.Content>
          <DataTableLoadError error={error} data-cy="project-summary" />
        </Card.Content>
      </Card>
    );
  }

  return (
    <div className={`grid gap-4 grid-cols-1 sm:grid-cols-2 ${hasBilling ? 'xl:grid-cols-4' : 'xl:grid-cols-3'}`}>
      {cards.map((card) => (
        <Card key={card.key}>
          <Card.Header className="flex items-center gap-4">
            <IconWrapper>{card.icon}</IconWrapper>
            <div>
              <p className="text-sm font-semibold">{card.title}</p>
              <p className="text-xs text-default-500">{card.description}</p>
            </div>
          </Card.Header>
          <Card.Content>
            {isLoading ? (
              <Skeleton className="h-6 w-24" />
            ) : card.value ? (
              <p className="text-3xl font-bold">{card.value}</p>
            ) : (
              <p className="text-default-400 text-sm">{t('summary.empty')}</p>
            )}
          </Card.Content>
        </Card>
      ))}
    </div>
  );
}
