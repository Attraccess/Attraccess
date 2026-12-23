import React, { useState } from 'react';
import {
  PageAction,
  PageHeader,
  TableDataLoadingIndicator,
  useDataTableQuery,
  useTranslations,
} from '@attraccess/plugins-frontend-ui';
import { PlusIcon, ShieldIcon } from 'lucide-react';
import { RoleWithUsageDto, useListPermissions, useListRoles } from '@attraccess/react-query-client';
import { RoleFormDrawer } from './role-form-drawer';
import { DeleteRoleModal } from './delete-role-modal';
import { RolesSectionTable } from '../settings/sections/roles/RolesSectionTable';

import en from './en.json';
import de from './de.json';

export const RolesPage: React.FC = () => {
  const { t } = useTranslations({ en, de });

  const rolesQuery = useListRoles();
  const { data: roles } = rolesQuery;
  const { isLoading, error } = useDataTableQuery(rolesQuery);
  const { data: permissions } = useListPermissions();

  const [formRole, setFormRole] = useState<RoleWithUsageDto | null>(null);
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [roleToDelete, setRoleToDelete] = useState<RoleWithUsageDto | null>(null);

  const openForm = (role: RoleWithUsageDto | null) => {
    setFormRole(role);
    setIsFormOpen(true);
  };

  return (
    <div data-cy="roles-page">
      <PageHeader
        title={t('title')}
        subtitle={t('subtitle')}
        backTo="/"
        icon={<ShieldIcon className="w-6 h-6" />}
        data-cy="roles-page-header"
        actions={
          [
            {
              key: 'create-role',
              label: t('actions.createRole'),
              icon: <PlusIcon className="w-4 h-4" />,
              variant: 'primary',
              onPress: () => openForm(null),
              dataCy: 'roles-page-create-role-button',
            },
          ] satisfies PageAction[]
        }
      />

      <div className="mt-6">
        {isLoading ? (
          <TableDataLoadingIndicator />
        ) : (
          <RolesSectionTable
            roles={roles ?? []}
            error={error}
            permissions={permissions}
            onEdit={openForm}
            onDelete={setRoleToDelete}
          />
        )}
      </div>

      <RoleFormDrawer isOpen={isFormOpen} onOpenChange={setIsFormOpen} role={formRole} />
      <DeleteRoleModal
        isOpen={roleToDelete !== null}
        onClose={() => setRoleToDelete(null)}
        role={roleToDelete}
        allRoles={roles ?? []}
      />
    </div>
  );
};

export default RolesPage;
