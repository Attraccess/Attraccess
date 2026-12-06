import type { PluginDataSummaryDto } from '@attraccess/react-query-client';
import { usePluginsTranslations } from '../usePluginsTranslations';

/** "3 tables, 1 reader, 0 BLE endpoints": what a plugin's data consists of. */
export function usePluginDataSummaryText() {
  const { t } = usePluginsTranslations();
  return (data: Pick<PluginDataSummaryDto, 'tables' | 'readers' | 'bleEndpoints'>) =>
    t('pluginData.summary', {
      tables: t('pluginData.tableCount', { count: data.tables.length }),
      readers: t('pluginData.readerCount', { count: data.readers }),
      bleEndpoints: t('pluginData.bleEndpointCount', { count: data.bleEndpoints }),
    });
}
