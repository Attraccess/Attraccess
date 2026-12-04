// A role's permission count, listing the permissions on hover and opening the role on press
// FEATURE: the roles table sorts and filters like every other table
import { Chip, Tooltip, TooltipContent, TooltipTrigger } from '@heroui/react';
import { Permission, RoleWithUsageDto } from '@attraccess/react-query-client';
import { Button, useTranslations } from '@attraccess/plugins-frontend-ui';
import { useRbacCatalogTranslations } from '../../../../hooks/useRbacCatalogTranslations';
import en from './en.json';
import de from './de.json';

interface RolePermissionsCellProps {
  role: RoleWithUsageDto;
  /** The permission catalog; `undefined` until it arrives. */
  permissions: Permission[] | undefined;
  onEdit: (role: RoleWithUsageDto) => void;
}

export function RolePermissionsCell({ role, permissions, onEdit }: Readonly<RolePermissionsCellProps>) {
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
