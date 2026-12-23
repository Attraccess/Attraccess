import { Permission, RoleWithUsageDto } from '@attraccess/react-query-client';
import { DataTable, useTranslations, type DataTableErrorState } from '@attraccess/plugins-frontend-ui';
import { useRoleColumns } from './useRoleColumns';
import en from './en.json';
import de from './de.json';

interface RolesSectionTableProps {
  roles: RoleWithUsageDto[];
  error: DataTableErrorState | null;
  /** The permission catalog, loaded by the section in parallel with the roles; `undefined` until it arrives. */
  permissions: Permission[] | undefined;
  onEdit: (role: RoleWithUsageDto) => void;
  onDelete: (role: RoleWithUsageDto) => void;
}

export function RolesSectionTable({ roles, error, permissions, onEdit, onDelete }: RolesSectionTableProps) {
  const { t } = useTranslations({ en, de });
  const columns = useRoleColumns({ permissions, onEdit, onDelete });
  return (
    <DataTable
      aria-label={t('table.ariaLabel')}
      columns={columns}
      rows={roles}
      error={error}
      search
      dependencies={[t, permissions]}
      rowProps={(role) => ({
        onAction: () => onEdit(role),
        'data-cy': `roles-table-row-${role.key}`,
      })}
    />
  );
}
