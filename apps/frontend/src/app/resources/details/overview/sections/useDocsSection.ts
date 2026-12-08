import { useTranslations } from '@attraccess/plugins-frontend-ui';
import type { ResourceSlotContext } from '@attraccess/plugins-frontend-sdk';
import { useGetOneResourceById } from '@attraccess/react-query-client';
import type { SectionState } from '../model/types';
import de from '../resourceOverview.de.json';
import en from '../resourceOverview.en.json';
import { documentationHeadline } from './documentationHeadline';

export function useDocsSection({ resourceId }: ResourceSlotContext): SectionState {
  const { t } = useTranslations({ en, de });
  const { data: resource, isLoading } = useGetOneResourceById({ path: { id: resourceId } });

  const markdown = resource?.documentationType === 'markdown' ? resource.documentationMarkdown : undefined;
  const url = resource?.documentationType === 'url' ? resource.documentationUrl : undefined;
  if (!markdown && !url) return { isLoading, isEmpty: !isLoading };

  const { steps, heading } = documentationHeadline(markdown ?? '');
  const value = url
    ? t('docs.linked')
    : steps
      ? t(steps === 1 ? 'docs.stepOne' : 'docs.steps', { number: steps })
      : (heading ?? t('docs.instructions'));

  return {
    summary: { value, hint: t('docs.hint') },
    link: { label: t('docs.link'), href: `/resources/${resourceId}/documentation` },
  };
}
