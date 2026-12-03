// Columns of the roles table: name, source, permission and user counts and the row actions
// FEATURE: the roles table sorts and filters like every other table
import { EyeIcon, LockIcon, PencilIcon, Trash2Icon } from 'lucide-react';
import { Chip, Tooltip, TooltipContent, TooltipTrigger } from '@heroui/react';
import { useNavigate } from 'react-router-dom';
import { Permission, RoleWithUsageDto } from '@attraccess/react-query-client';
import { Button, DataTableColumn, TableRowActions, useTranslations } from '@attraccess/plugins-frontend-ui';
import { useRbacCatalogTranslations } from '../../../../hooks/useRbacCatalogTranslations';
import en from './en.json';
import de from './de.json';

interface RoleColumnsOptions {
  /** The permission catalog; `undefined` until it arrives. */
  permissions: Permission[] | undefined;
  onEdit: (role: RoleWithUsageDto) => void;
  onDelete: (role: RoleWithUsageDto) => void;
}

function RolePermissionsCell({ role, permissions, onEdit }: Readonly<{ role: RoleWithUsageDto } & RoleColumnsOptions>) {
  const { t } = useTranslations({ en, de });
  const { permissionLabel, roleName } = useRbacCatalogTranslations();
  return (
    <Tooltip>
      <TooltipTrigger>
        <Button
          size="sm"
          variant="ghost"
          className="min-h-6 min-w-6 p-0"
          aria-label={t('table.actions.viewPermissions', { role: roleName(role) })}
          onPress={() => onEdit(role)}
          data-cy={`roles-table-permissions-${role.key}`}
        >
          <Chip size="sm" variant="secondary" className="pointer-events-none min-h-6 min-w-6">
            {role.rolePermissions?.length ?? 0}
          </Chip>
        </Button>
      </TooltipTrigger>
      <TooltipContent showArrow>
        <div className="max-w-64">
          {(role.rolePermissions ?? []).length > 0 ? (
            <ul className="list-disc pl-4 text-left">
              {role.rolePermissions?.map(({ permissionKey }) => (
                <li key={permissionKey}>
                  {permissionLabel(
                    permissions?.find((permission) => permission.key === permissionKey) ?? { key: permissionKey },
                  )}
                </li>
              ))}
            </ul>
          ) : (
            t('table.noPermissions')
          )}
        </div>
      </TooltipContent>
    </Tooltip>
  );
}

export function useRoleColumns(options: RoleColumnsOptions): DataTableColumn<RoleWithUsageDto>[] {
  const { onEdit, onDelete } = options;
  const { t } = useTranslations({ en, de });
  const { roleName, roleDescription } = useRbacCatalogTranslations();
  const navigate = useNavigate();

  return [
    {
      id: 'name',
      header: t('table.columns.name'),
      isRowHeader: true,
      sortable: true,
      searchable: true,
      sortValue: (role) => roleName(role),
      searchValue: (role) => [roleName(role), role.description ? roleDescription(role) : null, role.key],
      cell: (role) => (
        <div className="flex flex-col">
          <span className="font-medium">{roleName(role)}</span>
          {role.description ? <span className="text-xs text-muted line-clamp-1">{roleDescription(role)}</span> : null}
        </div>
      ),
    },
    {
      id: 'source',
      header: t('table.columns.source'),
      width: '0',
      sortable: true,
      sortValue: (role) => (role.isSystemManaged ? t('table.source.system') : t('table.source.custom')),
      cell: (role) =>
        role.isSystemManaged ? (
          <Tooltip>
            <TooltipTrigger tabIndex={0}>
              <Chip size="sm" color="default" variant="secondary" data-cy={`role-source-chip-${role.key}`}>
                <LockIcon className="w-3 h-3 mr-1" />
                {t('table.source.system')}
              </Chip>
            </TooltipTrigger>
            <TooltipContent showArrow>{t('table.systemRoleTooltip')}</TooltipContent>
          </Tooltip>
        ) : (
          <Chip size="sm" color="accent" variant="secondary" data-cy={`role-source-chip-${role.key}`}>
            {t('table.source.custom')}
          </Chip>
        ),
    },
    {
      id: 'permissions',
      header: t('table.columns.permissions'),
      width: '0',
      className: 'hidden sm:table-cell text-center',
      sortable: true,
      sortValue: (role) => role.rolePermissions?.length ?? 0,
      cell: (role) => <RolePermissionsCell role={role} {...options} />,
    },
    {
      id: 'users',
      header: t('table.columns.users'),
      width: '0',
      className: 'hidden sm:table-cell text-center',
      sortable: true,
      sortValue: (role) => role.userCount,
      cell: (role) => (
        <Button
          size="sm"
          variant="ghost"
          className="min-h-6 min-w-6 p-0"
          aria-label={t('table.actions.viewUsers', { role: roleName(role) })}
          onPress={() => navigate(`/users?roleId=${role.id}`)}
          data-cy={`roles-table-users-${role.key}`}
        >
          <Chip size="sm" variant="secondary" className="pointer-events-none min-h-6 min-w-6">
            {role.userCount}
          </Chip>
        </Button>
      ),
    },
    {
      id: 'actions',
      header: null,
      isActions: true,
      cell: (role) => (
        <TableRowActions
          itemName={roleName(role)}
          data-cy={`roles-table-actions-${role.key}`}
          actions={[
            {
              key: 'edit',
              label: role.isSystemManaged ? t('table.actions.view') : t('table.actions.edit'),
              icon: role.isSystemManaged ? EyeIcon : PencilIcon,
              onPress: () => onEdit(role),
              'data-cy': `roles-table-edit-${role.key}`,
            },
            {
              key: 'delete',
              label: t('table.actions.delete'),
              icon: Trash2Icon,
              tone: 'danger',
              isHidden: role.isSystemManaged,
              onPress: () => onDelete(role),
              'data-cy': `roles-table-delete-${role.key}`,
            },
          ]}
        />
      ),
    },
  ];
}
