// Columns of the MCP grants table: app, permissions, approval, last use, expiry and the revoke action
// FEATURE: the MCP grants table sorts and filters like every other table
import { Chip, Tooltip, TooltipContent, TooltipTrigger } from '@heroui/react';
import { Trash2 } from 'lucide-react';
import { DataTableColumn, DateTimeDisplay, TableRowActions, useTranslations } from '@attraccess/plugins-frontend-ui';
import type { McpOAuthGrantDto } from '@attraccess/react-query-client';
import { useShownPermissions } from '../../../components/permissionPicker/useShownPermissions';
import en from './en.json';
import de from './de.json';

/** More than this many permissions are collapsed to "+N more" (the full list is in the tooltip). */
const MAX_LISTED_PERMISSIONS = 3;

interface McpGrantColumnsOptions {
  labelOf: (permissionKey: string) => string;
  isRevoking: boolean;
  onRevoke: (grant: McpOAuthGrantDto) => Promise<void>;
}

export function useMcpGrantColumns(options: McpGrantColumnsOptions): DataTableColumn<McpOAuthGrantDto>[] {
  const { labelOf, isRevoking, onRevoke } = options;
  const { t } = useTranslations({ en, de });
  const isShown = useShownPermissions();
  const shownKeys = (grant: McpOAuthGrantDto) => grant.permissionKeys.filter(isShown);

  return [
    {
      id: 'client',
      header: t('grants.columns.client'),
      isRowHeader: true,
      sortable: true,
      searchable: true,
      sortValue: (grant) => grant.clientName,
      cell: (grant) => (
        <>
          <span className="break-words">{grant.clientName}</span>
          {!grant.registeredByOperator && (
            <Tooltip>
              <TooltipTrigger tabIndex={0} className="ml-2 inline-flex">
                <Chip size="sm" color="warning" variant="soft">
                  {t('grants.unverified')}
                </Chip>
              </TooltipTrigger>
              <TooltipContent showArrow>{t('grants.unverifiedHint')}</TooltipContent>
            </Tooltip>
          )}
        </>
      ),
    },
    {
      id: 'permissions',
      header: t('grants.columns.permissions'),
      sortable: true,
      sortValue: (grant) => shownKeys(grant).length,
      cell: (grant) => (
        <>
          <span>{shownKeys(grant).slice(0, MAX_LISTED_PERMISSIONS).map(labelOf).join(', ')}</span>
          {shownKeys(grant).length > MAX_LISTED_PERMISSIONS && (
            <Tooltip>
              <TooltipTrigger tabIndex={0} className="ml-2 inline-flex" data-cy="mcp-grant-more-permissions">
                <Chip size="sm" variant="soft">
                  {t('grants.morePermissions', { count: shownKeys(grant).length - MAX_LISTED_PERMISSIONS })}
                </Chip>
              </TooltipTrigger>
              <TooltipContent showArrow>{shownKeys(grant).map(labelOf).join(', ')}</TooltipContent>
            </Tooltip>
          )}
        </>
      ),
    },
    {
      id: 'approved',
      header: t('grants.columns.approved'),
      sortable: true,
      sortValue: (grant) => new Date(grant.createdAt),
      cell: (grant) => <DateTimeDisplay date={grant.createdAt} />,
    },
    {
      id: 'lastUsed',
      header: t('grants.columns.lastUsed'),
      sortable: true,
      sortValue: (grant) => (grant.lastUsedAt ? new Date(grant.lastUsedAt) : null),
      cell: (grant) => (grant.lastUsedAt ? <DateTimeDisplay date={grant.lastUsedAt} /> : t('grants.neverUsed')),
    },
    {
      id: 'expires',
      header: t('grants.columns.expires'),
      sortable: true,
      sortValue: (grant) => new Date(grant.expiresAt),
      cell: (grant) => <DateTimeDisplay date={grant.expiresAt} />,
    },
    {
      id: 'actions',
      header: null,
      isActions: true,
      cell: (grant) => (
        <TableRowActions
          itemName={grant.clientName}
          actions={[
            {
              key: 'revoke',
              label: t('grants.actions.revoke'),
              icon: Trash2,
              tone: 'danger',
              isDisabled: isRevoking,
              onPress: () => onRevoke(grant),
              confirm: {
                title: t('grants.revokeConfirm.title', { name: grant.clientName }),
                message: t('grants.revokeConfirm.message'),
              },
            },
          ]}
        />
      ),
    },
  ];
}
