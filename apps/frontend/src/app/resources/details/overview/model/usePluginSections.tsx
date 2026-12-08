import {
  PluginLiveUpdatesIdentityProvider,
  RESOURCE_OVERVIEW_SLOT,
  ResourceOverviewContribution,
} from '@attraccess/plugins-frontend-sdk';
import { PlugIcon } from 'lucide-react';
import { useMemo } from 'react';
import { usePluginSlotContributions } from '../../../../plugins/usePluginSlotContributions';
import { PluginBody } from './PluginBody';
import type { OverviewSectionDef, SectionState } from './types';

/** The `resource.overview` contributions the viewer may see, as page sections. */
export function usePluginSections(canUpdate: boolean, fallbackTitle: string): OverviewSectionDef[] {
  const entries = usePluginSlotContributions(RESOURCE_OVERVIEW_SLOT);

  return useMemo(
    () =>
      entries.flatMap(({ contribution, pluginName, manifestName }, index) => {
        const section = contribution as ResourceOverviewContribution;
        if (section.audience === 'managers' && !canUpdate) return [];
        const def: OverviewSectionDef = {
          key: `plugin:${manifestName ?? pluginName}:${section.key ?? index}`,
          zone: section.zone ?? 'reference',
          title: section.title ?? fallbackTitle,
          icon: section.icon ?? <PlugIcon className="size-4" />,
          isLegacy: !section.zone && !section.useSection,
          plugin: { pluginName, manifestName, contributionKey: section.key },
          // Called on the contribution, so a plugin may use `this` in its hook and body.
          useSection: section.useSection
            ? (context) => section.useSection?.(context) as SectionState
            : section.zone
              ? () => ({})
              : undefined,
          render: (context) => (
            <PluginLiveUpdatesIdentityProvider name={manifestName}>
              <PluginBody section={section} context={context} />
            </PluginLiveUpdatesIdentityProvider>
          ),
        };
        return [def];
      }),
    [entries, canUpdate, fallbackTitle],
  );
}
