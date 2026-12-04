// Columns of the API token table; the sortable ones are those the token list API sorts by
// FEATURE: a user's API tokens sort and search across all pages
import {
  DateTimeDisplay,
  type DataTableColumn,
  TableRowActions,
  useTranslations,
} from '@attraccess/plugins-frontend-ui';
import { Trash2 } from 'lucide-react';
import type { ApiTokenSortField } from '@attraccess/react-query-client';
import type { ApiToken } from './index';
import en from './en.json';
import de from './de.json';

/** Column ids the API token list sorts by (`ApiTokenSortField`). */
export const API_TOKEN_TABLE_SORT_COLUMNS: readonly `${ApiTokenSortField}`[] = ['name', 'lastUsedAt', 'expiresAt'];

interface ApiTokenColumnsOptions {
  isRevoking: boolean;
  onRevoke: (token: ApiToken) => Promise<void>;
}

export function useApiTokenColumns({ isRevoking, onRevoke }: ApiTokenColumnsOptions): DataTableColumn<ApiToken>[] {
  const { t } = useTranslations({ en, de });
  return [
    { id: 'name', header: t('columns.name'), isRowHeader: true, sortable: true, cell: (token) => token.name },
    { id: 'permissions', header: t('columns.permissions'), cell: (token) => token.permissionKeys.join(', ') },
    {
      id: 'lastUsedAt',
      header: t('columns.lastUsed'),
      sortable: true,
      cell: (token) => (token.lastUsedAt ? <DateTimeDisplay date={token.lastUsedAt} /> : t('neverUsed')),
    },
    {
      id: 'expiresAt',
      header: t('columns.expires'),
      sortable: true,
      cell: (token) => (token.expiresAt ? <DateTimeDisplay date={token.expiresAt} /> : t('neverExpires')),
    },
    {
      id: 'actions',
      header: '',
      isActions: true,
      cell: (token) => (
        <TableRowActions
          itemName={token.name}
          actions={[
            {
              key: 'revoke',
              label: t('actions.revoke'),
              icon: Trash2,
              tone: 'danger',
              isDisabled: isRevoking,
              onPress: () => onRevoke(token),
              confirm: {
                title: t('revokeConfirm.title', { name: token.name }),
                message: t('revokeConfirm.message'),
              },
            },
          ]}
        />
      ),
    },
  ];
}
