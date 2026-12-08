import { PluginSlotContribution } from '@attraccess/plugins-frontend-sdk';
import { useTranslationState } from '@attraccess/plugins-frontend-ui';
import { useMemo } from 'react';
import usePluginState from './plugin.state';

export interface SlotContributionEntry {
  contribution: PluginSlotContribution;
  // The plugin's self-reported name, for logs.
  pluginName: string;
  // The manifest name, which identifies the plugin for live updates.
  manifestName: string;
}

/** Every plugin contribution registered for `slotId`, without rendering it. */
export function usePluginSlotContributions(slotId: string): SlotContributionEntry[] {
  const { plugins } = usePluginState();
  // Contribution titles follow the UI language, so they are read again when it changes.
  const language = useTranslationState((state) => state.language);

  return useMemo(() => {
    return plugins.flatMap((manifest) => {
      let all: PluginSlotContribution[] | undefined;
      try {
        all = manifest.plugin.getSlotContributions?.();
      } catch (error) {
        console.error(
          `Attraccess Plugin System: getSlotContributions() of plugin "${manifest.plugin.getPluginName()}" threw`,
          error,
        );
        return [];
      }
      return (all ?? [])
        .filter((contribution) => contribution.slotId === slotId)
        .map((contribution) => ({
          contribution,
          pluginName: manifest.plugin.getPluginName(),
          manifestName: manifest.name,
        }));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plugins, slotId, language]);
}
