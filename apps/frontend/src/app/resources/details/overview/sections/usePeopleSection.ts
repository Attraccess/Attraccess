import { useTranslations } from '@attraccess/plugins-frontend-ui';
import type { ResourceSlotContext } from '@attraccess/plugins-frontend-sdk';
import type { SectionState } from '../model/types';
import de from '../resourceOverview.de.json';
import en from '../resourceOverview.en.json';
import { usePeopleCounts } from './usePeopleCounts';

export function usePeopleSection({ resourceId }: ResourceSlotContext): SectionState {
  const { t } = useTranslations({ en, de });
  const { introduced, introducers, isLoading } = usePeopleCounts(resourceId);

  return {
    isLoading,
    summary: isLoading
      ? undefined
      : {
          value: t('people.introduced', { number: introduced }),
          hint: t(introducers.length === 1 ? 'people.introducerOne' : 'people.introducers', {
            number: introducers.length,
          }),
        },
    link: { label: t('people.link'), href: `/resources/${resourceId}/people` },
  };
}
