import {
  RESOURCE_SETTINGS_SLOT,
  type ResourceSettingsContribution,
  type ResourceSettingsItem,
} from '@attraccess/plugins-frontend-sdk';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { PlugIcon } from 'lucide-react';
import { isValidElement, useMemo } from 'react';
import type { SettingsDirectoryGroup } from '../../components/settingsDirectory';
import { useAuth } from '../../hooks/useAuth';
import { PluginSettingsItemContent } from './PluginSettingsItemContent';
import { PluginSlotBoundary } from './PluginSlotBoundary';
import { usePluginSlotContributions } from './usePluginSlotContributions';
import en from './PluginSettingsSlots.en.json';
import de from './PluginSettingsSlots.de.json';

const nonEmptyString = (value: unknown): value is string => typeof value === 'string' && value.length > 0;

/**
 * The entries of `settingsItems` the directory can show. The directory reads them outside the plugin's error
 * boundary, so a malformed entry is dropped instead of taking the page down; so is a repeated key.
 */
function validSettingsItems(items: unknown): ResourceSettingsItem[] {
  if (!Array.isArray(items)) return [];
  const keys = new Set<string>();
  return items.flatMap((item: unknown) => {
    if (typeof item !== 'object' || item === null) return [];
    const { key, title, description, icon, searchTerms, render } = item as Record<string, unknown>;
    if (!nonEmptyString(key) || !nonEmptyString(title) || typeof render !== 'function' || keys.has(key)) return [];
    keys.add(key);
    return [
      {
        key,
        title,
        description: typeof description === 'string' ? description : '',
        // Only a React element is drawn as the row's icon; anything else leaves the row without one.
        icon: isValidElement(icon) ? icon : undefined,
        searchTerms: Array.isArray(searchTerms)
          ? searchTerms.filter((term): term is string => typeof term === 'string')
          : undefined,
        render: render as ResourceSettingsItem['render'],
      },
    ];
  });
}

/**
 * The plugin entries of a resource's settings directory: one group per contribution, after the core groups.
 * A contribution without valid `settingsItems` becomes one entry that shows its `render()`. Without
 * `resources.update` there are none, and no plugin code runs.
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
      const contributionKey = nonEmptyString(contribution.key) ? contribution.key : undefined;
      const title = nonEmptyString(contribution.title) ? contribution.title : t('resourceSettings');
      const items = validSettingsItems(settingsItems);
      const entries: ResourceSettingsItem[] = items.length
        ? items
        : [
            {
              key: 'settings',
              title,
              description: t('pluginEntryDescription', { plugin: manifestName }),
              icon: <PlugIcon size={19} />,
              render: contribution.render,
            },
          ];
      return {
        // Contribution keys are unique only within a plugin.
        key: `plugin:${manifestName}:${contributionKey ?? index}`,
        label: nonEmptyString(groupLabel) ? groupLabel : title,
        items: entries.map((entry) => ({
          key: entry.key,
          title: entry.title,
          description: entry.description,
          // The directory renders the icon in its row, outside the entry's boundary.
          icon: entry.icon ? (
            <PluginSlotBoundary
              pluginName={pluginName}
              slotId={RESOURCE_SETTINGS_SLOT}
              contributionKey={contributionKey}
            >
              {entry.icon}
            </PluginSlotBoundary>
          ) : undefined,
          searchTerms: entry.searchTerms,
          content: (
            <PluginSettingsItemContent
              slotId={RESOURCE_SETTINGS_SLOT}
              pluginName={pluginName}
              manifestName={manifestName}
              contributionKey={contributionKey}
              context={context}
              render={entry.render}
            />
          ),
        })),
      };
    });
  }, [allowed, contributions, resourceId, t]);
}
