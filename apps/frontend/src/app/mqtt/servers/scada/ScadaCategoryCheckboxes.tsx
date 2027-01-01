import { Checkbox, CheckboxGroup, Description, Label } from '@heroui/react';
import { SCADA_CATEGORIES } from '@attraccess/application-models';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import type { ScadaCategoriesDto, ScadaFeedPluginDto, UpdateScadaFeedDto } from '@attraccess/react-query-client';
import { useModuleLicense } from '../../../../components/licenseRefusal/useModuleLicense';
import { isPluginShownOn } from './scadaFeedSettings';
import en from './en.json';
import de from './de.json';

const CATEGORIES: readonly (keyof ScadaCategoriesDto)[] = SCADA_CATEGORIES;

const PLUGIN_PREFIX = 'plugin:';

interface ScadaCategoryCheckboxesProps {
  categories: ScadaCategoriesDto;
  pluginCategories: UpdateScadaFeedDto['pluginCategories'];
  /** As stored: switching a plugin back to it restores it, so the default keeps applying. */
  savedPluginCategories: UpdateScadaFeedDto['pluginCategories'];
  plugins: ScadaFeedPluginDto[];
  onChange: (patch: Pick<UpdateScadaFeedDto, 'categories' | 'pluginCategories'>) => void;
}

/**
 * The core data categories, then one entry per plugin that contributes data. A plugin without a setting is on,
 * unless it has personal metrics. Only a plugin the admin switches gets a setting, so the default keeps applying.
 */
/** Settings of plugins that contribute nothing right now are kept; a plugin switched back gets its stored state. */
function nextPluginCategories(
  values: string[],
  plugins: ScadaFeedPluginDto[],
  current: Record<string, boolean>,
  saved: Record<string, boolean>,
): Record<string, boolean> {
  const next = { ...current };
  for (const plugin of plugins) {
    const on = values.includes(`${PLUGIN_PREFIX}${plugin.name}`);
    if (on === isPluginShownOn(plugin, current)) continue;
    if (on !== isPluginShownOn(plugin, saved)) next[plugin.name] = on;
    else if (Object.hasOwn(saved, plugin.name)) next[plugin.name] = saved[plugin.name];
    else delete next[plugin.name];
  }
  return next;
}

export function ScadaCategoryCheckboxes({
  categories,
  pluginCategories,
  savedPluginCategories,
  plugins,
  onChange,
}: Readonly<ScadaCategoryCheckboxesProps>) {
  const { t } = useTranslations({ en, de });
  // No checkbox for maintenance without the module. The stored choice stays: the group keeps values it does not show.
  const hasMaintenance = useModuleLicense('maintenance').status === 'licensed';
  const entries = [
    ...CATEGORIES.filter((category) => category !== 'maintenance' || hasMaintenance).map((category) => ({
      value: category,
      label: t(`categories.${category}`),
      note: t(`categoryDescriptions.${category}`),
    })),
    ...plugins.map((plugin) => ({
      value: `${PLUGIN_PREFIX}${plugin.name}`,
      label: t('pluginCategory', { name: plugin.name }),
      note: plugin.hasPersonalMetrics ? t('pluginPersonalNote') : null,
    })),
  ];
  const selected = [
    ...CATEGORIES.filter((category) => categories[category]),
    ...plugins.filter((plugin) => isPluginShownOn(plugin, pluginCategories)).map((p) => `${PLUGIN_PREFIX}${p.name}`),
  ];

  return (
    <CheckboxGroup
      value={selected}
      onChange={(values) =>
        onChange({
          categories: Object.fromEntries(
            CATEGORIES.map((category) => [category, values.includes(category)]),
          ) as ScadaCategoriesDto,
          pluginCategories: nextPluginCategories(values, plugins, pluginCategories, savedPluginCategories),
        })
      }
      data-cy="scada-feed-categories"
    >
      <Label>{t('categoriesLabel')}</Label>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
        {entries.map((entry) => (
          <Checkbox key={entry.value} value={entry.value} data-cy={`scada-feed-category-${entry.value}`}>
            <Checkbox.Content>
              <Checkbox.Control>
                <Checkbox.Indicator />
              </Checkbox.Control>
              {entry.label}
            </Checkbox.Content>
            {entry.note && <Description>{entry.note}</Description>}
          </Checkbox>
        ))}
      </div>
    </CheckboxGroup>
  );
}
