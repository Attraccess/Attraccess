import { ResourceIntroducerType } from '@attraccess/react-query-client';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { ResourceIntroducersList } from '../../../../../components/ResourceIntroducersList';
import de from '../resourceOverview.de.json';
import en from '../resourceOverview.en.json';
import { usePeopleCounts } from './usePeopleCounts';

export function PeopleBody({ resourceId }: Readonly<{ resourceId: number }>) {
  const { t } = useTranslations({ en, de });
  const { introduced } = usePeopleCounts(resourceId);
  return (
    <div className="flex flex-col gap-4 text-sm">
      <dl className="flex justify-between gap-3">
        <dt>{t('people.introducedLabel')}</dt>
        <dd className="font-medium tabular-nums">{introduced}</dd>
      </dl>
      <ResourceIntroducersList
        resourceId={resourceId}
        title={t('people.introducersLabel')}
        emptyText={t('people.noIntroducers')}
        type={ResourceIntroducerType.INTRODUCER}
      />
    </div>
  );
}
