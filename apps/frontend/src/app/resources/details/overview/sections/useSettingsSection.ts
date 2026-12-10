import { useTranslations } from '@attraccess/plugins-frontend-ui';
import type { ResourceSlotContext } from '@attraccess/plugins-frontend-sdk';
import type { SectionState } from '../model/types';
import de from '../resourceOverview.de.json';
import en from '../resourceOverview.en.json';
import { useSettingsLinks } from './useSettingsLinks';

export function useSettingsSection({ resourceId }: ResourceSlotContext): SectionState {
  const { t } = useTranslations({ en, de });
  const links = useSettingsLinks(resourceId);
  return {
    summary: { value: t('settings.count', { number: links.length }), hint: t('settings.hint') },
    link: { label: t('settings.link'), href: `/resources/${resourceId}/settings` },
  };
}
