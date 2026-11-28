import { Checkbox, CheckboxGroup, Description, Label } from '@heroui/react';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import type { ScadaCategoriesDto, ScadaFeedPluginDto, UpdateScadaFeedDto } from '@attraccess/react-query-client';
import en from './en.json';
import de from './de.json';

const CATEGORIES = [
  'resourceState',
  'usageSessions',
  'releaseDecisions',
  'meters',
  'maintenance',
  'deviceHealth',
] as const satisfies readonly (keyof ScadaCategoriesDto)[];

const PLUGIN_PREFIX = 'plugin:';

interface ScadaCategoryCheckboxesProps {
  categories: ScadaCategoriesDto;
  pluginCategories: UpdateScadaFeedDto['pluginCategories'];
  plugins: ScadaFeedPluginDto[];
  onChange: (patch: Pick<UpdateScadaFeedDto, 'categories' | 'pluginCategories'>) => void;
}

/** The core data categories, then one entry per plugin that contributes data. A plugin without a setting is on. */
export function ScadaCategoryCheckboxes({
  categories,
  pluginCategories,
  plugins,
  onChange,
}: Readonly<ScadaCategoryCheckboxesProps>) {
  const { t } = useTranslations({ en, de });
  const entries = [
    ...CATEGORIES.map((category) => ({ value: category, label: t(`categories.${category}`), note: null })),
    ...plugins.map((plugin) => ({
      value: `${PLUGIN_PREFIX}${plugin.name}`,
      label: t('pluginCategory', { name: plugin.name }),
      note: plugin.hasPersonalMetrics ? t('pluginPersonalNote') : null,
    })),
  ];
  const selected = [
    ...CATEGORIES.filter((category) => categories[category]),
    ...plugins.filter((plugin) => pluginCategories[plugin.name] !== false).map((p) => `${PLUGIN_PREFIX}${p.name}`),
  ];

  return (
    <CheckboxGroup
      value={selected}
      onChange={(values) =>
        onChange({
          categories: Object.fromEntries(
            CATEGORIES.map((category) => [category, values.includes(category)]),
          ) as ScadaCategoriesDto,
          // Settings of plugins that contribute nothing right now are kept.
          pluginCategories: {
            ...pluginCategories,
            ...Object.fromEntries(
              plugins.map((plugin) => [plugin.name, values.includes(`${PLUGIN_PREFIX}${plugin.name}`)]),
            ),
          },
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
