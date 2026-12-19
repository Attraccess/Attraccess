import { Key, Pencil, Trash2 } from 'lucide-react';
import { SsoProvider } from '@attraccess/react-query-client';
import { DataTable, DataTableColumn, TableRowActions, useTranslations } from '@attraccess/plugins-frontend-ui';
import en from './en.json';
import de from './de.json';
import { ssoProviderPath } from './ssoProviderPath';

interface SSOProvidersTableProps {
  providers: SsoProvider[];
  onEdit: (provider: SsoProvider) => void;
  /** Runs after the user confirmed; rejects to keep the confirmation open. */
  onDelete: (id: number) => Promise<unknown>;
}

export const SSOProvidersTable = ({ providers, onEdit, onDelete }: SSOProvidersTableProps) => {
  const { t } = useTranslations({ en, de });

  if (!providers || providers.length === 0) {
    return (
      <div className="text-center p-8 rounded-lg border dark:border-gray-700 border-gray-200">
        <div className="text-gray-500 dark:text-gray-400">{t('noProviders')}</div>
      </div>
    );
  }

  const columns: DataTableColumn<SsoProvider>[] = [
    {
      id: 'id',
      header: t('id'),
      isRowHeader: true,
      sortable: true,
      sortValue: (provider) => provider.id,
      cell: (provider) => <span className="font-mono text-sm">{provider.id}</span>,
    },
    {
      id: 'name',
      header: t('name'),
      sortable: true,
      searchable: true,
      sortValue: (provider) => provider.name,
      cell: (provider) => (
        <div className="flex items-center gap-2">
          <Key size={16} />
          {provider.name}
        </div>
      ),
    },
    {
      id: 'type',
      header: t('type'),
      sortable: true,
      searchable: true,
      sortValue: (provider) => provider.type,
      cell: (provider) => provider.type,
    },
    {
      id: 'actions',
      header: null,
      isActions: true,
      cell: (provider) => (
        <TableRowActions
          itemName={provider.name}
          actions={[
            {
              key: 'edit',
              label: t('edit'),
              icon: Pencil,
              onPress: () => onEdit(provider),
              'data-cy': `sso-provider-edit-button-${provider.id}`,
            },
            {
              key: 'delete',
              label: t('deleteText'),
              icon: Trash2,
              tone: 'danger',
              onPress: () => onDelete(provider.id),
              'data-cy': `sso-provider-delete-button-${provider.id}`,
              confirm: {
                title: t('deleteConfirmTitle', { name: provider.name }),
                message: t('deleteConfirmation', { name: provider.name }),
                cancelLabel: t('cancel'),
                confirmDataCy: 'sso-provider-delete-confirm-button',
              },
            },
          ]}
        />
      ),
    },
  ];

  return (
    <DataTable
      aria-label={t('table.ariaLabel')}
      columns={columns}
      rows={providers}
      getRowHref={(provider) => ssoProviderPath(provider.id)}
      search
      urlPrefix="sso"
      data-cy="sso-providers-table"
    />
  );
};
