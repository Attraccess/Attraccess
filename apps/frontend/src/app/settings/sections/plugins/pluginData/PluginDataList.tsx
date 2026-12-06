import type { PluginDataSummaryDto } from '@attraccess/react-query-client';
import { Chip } from '@heroui/react';
import { usePluginsTranslations } from '../usePluginsTranslations';
import { usePluginDataSummaryText } from './usePluginDataSummaryText';

interface Props {
  data: readonly PluginDataSummaryDto[];
  'data-cy'?: string;
}

/** Each plugin's data ("Cool Plugin · 1 table, 2 readers, 0 BLE endpoints"), protected data marked as such. */
export function PluginDataList({ data, 'data-cy': dataCy }: Readonly<Props>) {
  const { t } = usePluginsTranslations();
  const describeData = usePluginDataSummaryText();
  return (
    <ul className="flex flex-col gap-1" data-cy={dataCy}>
      {data.map((item) => (
        <li key={item.pluginId} className="break-words">
          {item.pluginName} · {describeData(item)}
          {item.protected ? (
            <>
              {' '}
              <Chip size="sm" variant="soft" color="danger">
                {t('pluginData.protected')}
              </Chip>
            </>
          ) : null}
        </li>
      ))}
    </ul>
  );
}
