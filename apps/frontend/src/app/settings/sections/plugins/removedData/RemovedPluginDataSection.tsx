import { DataTable, type DataTableColumn, StatusAlert, TableRowActions } from '@attraccess/plugins-frontend-ui';
import { type PluginDataSummaryDto, useGetRemovedPluginData } from '@attraccess/react-query-client';
import { Chip } from '@heroui/react';
import { Trash2 } from 'lucide-react';
import { useId, useState } from 'react';
import { usePluginDataSummaryText } from '../pluginData/usePluginDataSummaryText';
import { usePluginsTranslations } from '../usePluginsTranslations';
import { DeleteRemovedPluginDataDialog } from './DeleteRemovedPluginDataDialog';

/**
 * Settings → Plugins: the data of plugins that are no longer installed (their tables, readers and BLE endpoints),
 * read from the host's own records, so no plugin bundle is needed. Installing a plugin again takes its data back and
 * drops it from this list. Hidden while there is nothing to list.
 */
export function RemovedPluginDataSection() {
  const { t } = usePluginsTranslations();
  const describeData = usePluginDataSummaryText();
  const { data: removed, isError } = useGetRemovedPluginData();
  const titleId = useId();
  const [deleting, setDeleting] = useState<PluginDataSummaryDto | null>(null);
  const nameOf = (data: PluginDataSummaryDto) =>
    data.pluginName ?? t('removedData.unknownPlugin', { pluginId: data.pluginId });

  if (isError) {
    return <StatusAlert status="danger" title={t('removedData.loadError')} data-cy="removed-plugin-data-load-error" />;
  }
  if (!removed?.length) return null;

  const columns: DataTableColumn<PluginDataSummaryDto>[] = [
    {
      id: 'plugin',
      header: t('removedData.columns.plugin'),
      isRowHeader: true,
      sortable: true,
      searchable: true,
      sortValue: nameOf,
      cell: (data) => <span className="break-all">{nameOf(data)}</span>,
    },
    {
      id: 'data',
      header: t('removedData.columns.data'),
      cell: (data) => (
        <div className="flex flex-col gap-1">
          <span>{describeData(data)}</span>
          {data.storageUnknown ? (
            <span className="text-sm text-muted" data-cy={`removed-plugin-data-storage-unknown-${data.pluginId}`}>
              {t('removedData.storageUnknown')}
            </span>
          ) : null}
        </div>
      ),
    },
    {
      id: 'protection',
      header: t('removedData.columns.protection'),
      className: 'hidden sm:table-cell',
      sortable: true,
      sortValue: (data) => data.protected,
      cell: (data) =>
        data.protected ? (
          <Chip variant="soft" color="danger">
            {t('pluginData.protected')}
          </Chip>
        ) : (
          t('removedData.notProtected')
        ),
    },
    {
      id: 'actions',
      header: null,
      isActions: true,
      // Data the host cannot fully delete (tables it has no record of) offers no delete: the server would refuse it.
      cell: (data) =>
        data.storageUnknown ? null : (
          <TableRowActions
            itemName={nameOf(data)}
            data-cy={`removed-plugin-data-actions-${data.pluginId}`}
            actions={[
              {
                key: 'delete',
                label: t('removedData.delete'),
                icon: Trash2,
                tone: 'danger',
                onPress: () => setDeleting(data),
                'data-cy': `removed-plugin-data-delete-${data.pluginId}`,
              },
            ]}
          />
        ),
    },
  ];

  return (
    <section aria-labelledby={titleId} className="flex flex-col gap-2" data-cy="removed-plugin-data-section">
      <div className="flex flex-col gap-1">
        <h3 id={titleId} className="font-semibold text-foreground">
          {t('removedData.title')}
        </h3>
        <p className="text-sm text-muted">{t('removedData.description')}</p>
      </div>
      <DataTable
        aria-label={t('removedData.title')}
        columns={columns}
        rows={removed}
        search
        getRowId={(data) => data.pluginId}
        urlPrefix="removedData"
        data-cy="removed-plugin-data-table"
      />
      <DeleteRemovedPluginDataDialog data={deleting} onClose={() => setDeleting(null)} />
    </section>
  );
}
