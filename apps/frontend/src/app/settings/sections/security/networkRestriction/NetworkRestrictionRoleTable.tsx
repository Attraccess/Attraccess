import { Checkbox } from '@heroui/react';
import { DataTable, DataTableColumn, useTranslations } from '@attraccess/plugins-frontend-ui';
import { NetworkRestrictedAction, NetworkRestrictionRoleActionsDto } from '@attraccess/react-query-client';
import { useRbacCatalogTranslations } from '../../../../../hooks/useRbacCatalogTranslations';
import en from './en.json';
import de from './de.json';

interface NetworkRestrictionRoleTableProps {
  roles: NetworkRestrictionRoleActionsDto[];
  actions: NetworkRestrictedAction[];
  /** The actions each role allows from outside, as edited (by role id). */
  value: Record<number, NetworkRestrictedAction[]>;
  onToggle: (roleId: number, action: NetworkRestrictedAction, allowed: boolean) => void;
}

/** Roles as rows, restricted actions as columns: a checked box lets the role's members do it from outside. */
export function NetworkRestrictionRoleTable({
  roles,
  actions,
  value,
  onToggle,
}: Readonly<NetworkRestrictionRoleTableProps>) {
  const { t } = useTranslations({ en, de });
  const { roleName } = useRbacCatalogTranslations();
  const columns: DataTableColumn<NetworkRestrictionRoleActionsDto>[] = [
    {
      id: 'role',
      header: t('roles.role'),
      isRowHeader: true,
      // The role column stays put while the action columns scroll sideways on narrow screens.
      headerClassName: 'sticky left-0 z-10 bg-surface-secondary',
      cellClassName: 'sticky left-0 z-10 bg-surface',
      cell: (role) => roleName(role),
    },
    ...actions.map((action): DataTableColumn<NetworkRestrictionRoleActionsDto> => ({
      id: action,
      header: t(`actions.${action}`),
      className: 'text-center',
      cell: (role) => (
        <Checkbox
          aria-label={t('roles.allow', { role: roleName(role), action: t(`actions.${action}`) })}
          isSelected={(value[role.roleId] ?? role.actions).includes(action)}
          onChange={(allowed) => onToggle(role.roleId, action, allowed)}
          data-cy={`network-restriction-${role.key}-${action}`}
        >
          <Checkbox.Content>
            <Checkbox.Control>
              <Checkbox.Indicator />
            </Checkbox.Control>
          </Checkbox.Content>
        </Checkbox>
      ),
    })),
  ];

  // Rows are being edited, in role order: not sortable.
  return (
    <DataTable<NetworkRestrictionRoleActionsDto>
      aria-label={t('roles.ariaLabel')}
      columns={columns}
      rows={roles}
      getRowId={(role) => role.roleId}
      rowProps={(role) => ({ 'data-cy': `network-restriction-role-${role.key}` })}
      dependencies={[t, value]}
      contentProps={{ 'data-testid': 'network-restriction-role-table' }}
    />
  );
}
