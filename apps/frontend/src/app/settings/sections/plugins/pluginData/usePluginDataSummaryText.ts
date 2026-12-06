import type { PluginDataSummaryDto } from '@attraccess/react-query-client';
import { usePluginsTranslations } from '../usePluginsTranslations';

/** "3 tables, 2 readers, 0 BLE endpoints": what a plugin's data consists of. */
export function usePluginDataSummaryText() {
  const { t } = usePluginsTranslations();
  return (data: Pick<PluginDataSummaryDto, 'tables' | 'readers' | 'bleEndpoints'>) =>
    t('pluginData.summary', { tables: data.tables.length, readers: data.readers, bleEndpoints: data.bleEndpoints });
}
