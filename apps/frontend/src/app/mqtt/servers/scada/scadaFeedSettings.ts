import { SCADA_CATEGORIES } from '@attraccess/application-models';
import type { ScadaFeedDto, ScadaFeedPluginDto, UpdateScadaFeedDto } from '@attraccess/react-query-client';

/** The editable part of a feed: what the form sends. */
export const toSettings = ({ plugins: _plugins, ...settings }: ScadaFeedDto): UpdateScadaFeedDto => settings;

/** As the API decides it: the admin's choice, else on unless the plugin has personal metrics. */
export const isPluginShownOn = (plugin: ScadaFeedPluginDto, chosen: Record<string, boolean>): boolean =>
  chosen[plugin.name] ?? !plugin.hasPersonalMetrics;

/** Equal for settings the API would store the same way: an empty primary host is none, key order does not count. */
export function sameSettings(a: UpdateScadaFeedDto, b: UpdateScadaFeedDto): boolean {
  const comparable = (settings: UpdateScadaFeedDto) =>
    JSON.stringify([
      settings.enabled,
      settings.groupId,
      settings.edgeNodeId,
      settings.primaryHostId || null,
      SCADA_CATEGORIES.map((category) => settings.categories[category]),
      Object.entries(settings.pluginCategories).sort(([x], [y]) => x.localeCompare(y)),
      settings.personalData,
      settings.publishValuesAfterBirth ?? true,
    ]);
  return comparable(a) === comparable(b);
}
