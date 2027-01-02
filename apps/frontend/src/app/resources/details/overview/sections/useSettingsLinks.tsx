import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { RESOURCE_SETTINGS_SLOT } from '@attraccess/plugins-frontend-sdk';
import { useModuleLicense } from '../../../../../components/licenseRefusal/useModuleLicense';
import { usePluginSlotContributions } from '../../../../plugins/usePluginSlotContributions';
import settingsDe from '../../../settings/de.json';
import settingsEn from '../../../settings/en.json';
import de from '../resourceOverview.de.json';
import en from '../resourceOverview.en.json';

export interface SettingsLink {
  key: string;
  title: string;
  href: string;
}

/** Every settings section of a resource, named as on the settings page. Topics without a page of their own link to it. */
export function useSettingsLinks(resourceId: number): SettingsLink[] {
  const { t } = useTranslations({ en: { ...settingsEn, ...en }, de: { ...settingsDe, ...de } });
  const hasReaders = useModuleLicense('attractap').status === 'licensed';
  const plugins = usePluginSlotContributions(RESOURCE_SETTINGS_SLOT);
  const base = `/resources/${resourceId}`;
  const topic = (key: string, path = 'settings') => ({
    key,
    title: t(`topics.${key}.title`),
    href: `${base}/${path}`,
  });

  return [
    topic('details'),
    topic('behavior'),
    topic('metadata'),
    topic('retraining'),
    topic('supervision'),
    ...(hasReaders ? [topic('readerUi')] : []),
    topic('groups', 'groups'),
    topic('forms', 'forms'),
    topic('flows', 'flows'),
    topic('healthNotifications'),
    topic('diagnostics', 'diagnostics'),
    { key: 'documentation', title: t('settings.documentation'), href: `${base}/documentation/edit` },
    ...plugins.map(({ contribution, pluginName }, index) => ({
      key: `${pluginName}-${contribution.key ?? index}`,
      title: contribution.title ?? pluginName,
      href: `${base}/settings`,
    })),
  ];
}
