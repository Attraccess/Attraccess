import { DataTable, DataTableColumn, useDataTableQuery } from '@attraccess/plugins-frontend-ui';
import { LoadedPluginManifest, useGetPlugins } from '@attraccess/react-query-client';
import type { FailedPlugin, MarketplaceDetailRequest, VersionPlugin } from '../types';
import { usePluginsTranslations } from '../usePluginsTranslations';
import { PluginRow } from './PluginRow';
import { useInstalledNpmPlugins } from './useInstalledNpmPlugins';

interface Props {
  onShowError: (plugin: FailedPlugin) => void;
  onShowDetails: (request: MarketplaceDetailRequest) => void;
  onManageVersion: (plugin: VersionPlugin) => void;
  onDelete: (pluginId: string) => void;
}

export function PluginsTable({ onShowError, onShowDetails, onManageVersion, onDelete }: Props) {
  const { t } = usePluginsTranslations();
  const pluginsQuery = useGetPlugins();
  const { data: plugins } = pluginsQuery;
  const pluginsState = useDataTableQuery(pluginsQuery);
  const { installedByDirectory } = useInstalledNpmPlugins();
  const registryUrl = (plugin: LoadedPluginManifest) => installedByDirectory.get(plugin.pluginDirectory)?.registryUrl;

  // The cells are rendered by PluginRow; the columns only define headers, sorting and search.
  const columns: DataTableColumn<LoadedPluginManifest>[] = [
    {
      id: 'name',
      header: t('columns.name'),
      isRowHeader: true,
      sortable: true,
      searchable: true,
      sortValue: (plugin) => plugin.name,
    },
    { id: 'version', header: t('columns.version'), sortable: true, sortValue: (plugin) => plugin.version },
    {
      id: 'directory',
      header: t('columns.directory'),
      className: 'hidden sm:table-cell',
      sortable: true,
      searchable: true,
      sortValue: (plugin) => plugin.pluginDirectory,
    },
    { id: 'permissions', header: t('columns.permissions'), className: 'hidden sm:table-cell' },
    {
      id: 'source',
      header: t('columns.source'),
      className: 'hidden md:table-cell',
      sortable: true,
      searchable: true,
      sortValue: registryUrl,
    },
    { id: 'status', header: t('columns.status'), sortable: true, sortValue: (plugin) => plugin.status },
    { id: 'actions', header: null, isActions: true },
  ];

  return (
    <DataTable
      aria-label={t('title')}
      columns={columns}
      rows={plugins}
      {...pluginsState}
      search
      urlPrefix="installed"
      // Arrow mode (child focus): arrow keys land on the row's actions trigger, and focus returns to that trigger
      // when its menu or a dialog opened from it closes, instead of to the last focused cell.
      contentProps={{ keyboardNavigationBehavior: 'arrow' }}
      dependencies={[installedByDirectory, onShowError, onShowDetails, onManageVersion, onDelete]}
      renderRow={(plugin) => (
        <PluginRow
          plugin={plugin}
          installed={installedByDirectory.get(plugin.pluginDirectory)}
          onShowError={onShowError}
          onShowDetails={onShowDetails}
          onManageVersion={onManageVersion}
          onDelete={onDelete}
        />
      )}
      data-cy="plugins-list-table"
    />
  );
}
