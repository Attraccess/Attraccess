import { PageHeader, RoutedTabs, useTranslations } from '@attraccess/plugins-frontend-ui';
import { useAuth } from '../../hooks/useAuth';
import de from './de.json';
import en from './en.json';

/** Title of both statistics pages. The tabs show only for people who may see the figures of all members. */
export function StatisticsHeader({ subtitle }: Readonly<{ subtitle: string }>) {
  const { t } = useTranslations({ de, en });
  const { hasPermission } = useAuth();

  return (
    <>
      <PageHeader title={t('title')} subtitle={subtitle} noMargin />
      {hasPermission('resources.reports.export') && (
        <RoutedTabs
          basePath="/statistics"
          aria-label={t('title')}
          items={[
            { key: 'mine', label: t('tabs.mine'), path: '' },
            { key: 'workshop', label: t('tabs.workshop'), path: 'workshop' },
          ]}
          data-cy="statistics-tabs"
        />
      )}
    </>
  );
}
