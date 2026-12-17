import {
  RESOURCE_SETTINGS_SLOT,
  type ResourceSettingsContribution,
  type ResourceSettingsItem,
} from '@attraccess/plugins-frontend-sdk';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { PlugIcon } from 'lucide-react';
import { useMemo } from 'react';
import type { SettingsDirectoryGroup } from '../../components/settingsDirectory';
import { useAuth } from '../../hooks/useAuth';
import { PluginSettingsItemContent } from './PluginSettingsItemContent';
import { usePluginSlotContributions } from './usePluginSlotContributions';
import en from './PluginSettingsSlots.en.json';
import de from './PluginSettingsSlots.de.json';

/**
 * The plugin entries of a resource's settings directory: one group per contribution, after the core groups.
 * A contribution without `settingsItems` becomes one entry that shows its `render()`. Without `resources.update`
 * there are none, and no plugin code runs.
 */
export function useResourcePluginSettingsGroups(resourceId: number): SettingsDirectoryGroup[] {
  const { t } = useTranslations({ en, de });
  const { hasPermission } = useAuth();
  const contributions = usePluginSlotContributions(RESOURCE_SETTINGS_SLOT);
  const allowed = hasPermission('resources.update');

  return useMemo(() => {
    if (!allowed) return [];
    const context = { resourceId };
    return contributions.map(({ contribution, pluginName, manifestName }, index) => {
      const { settingsItems, groupLabel } = contribution as ResourceSettingsContribution;
      const groupKey = `plugin:${contribution.key ?? `${pluginName}-${index}`}`;
      const title = contribution.title ?? t('resourceSettings');
      const entries: Pick<ResourceSettingsItem, 'key' | 'title' | 'description' | 'icon' | 'searchTerms' | 'render'>[] =
        settingsItems?.length
          ? settingsItems
          : [
              {
                key: 'settings',
                title,
                description: t('pluginEntryDescription', { plugin: pluginName }),
                icon: <PlugIcon size={19} />,
                render: contribution.render,
              },
            ];
      return {
        key: groupKey,
        label: groupLabel ?? title,
        items: entries.map((entry) => ({
          key: entry.key,
          title: entry.title,
          description: entry.description,
          icon: entry.icon,
          searchTerms: entry.searchTerms,
          content: (
            <PluginSettingsItemContent
              slotId={RESOURCE_SETTINGS_SLOT}
              pluginName={pluginName}
              manifestName={manifestName}
              contributionKey={contribution.key}
              context={context}
              render={entry.render}
            />
          ),
        })),
      };
    });
  }, [allowed, contributions, resourceId, t]);
}
