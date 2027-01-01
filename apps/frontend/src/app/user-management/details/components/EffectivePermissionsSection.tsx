import { useListPermissions, useListRoles, useGetUserRoleAssignments } from '@attraccess/react-query-client';
import { DataTableLoadError, useDataTableQuery, useTranslations } from '@attraccess/plugins-frontend-ui';
import { useMemo, type ReactNode } from 'react';
import { PermissionChipGroups } from '../../../../components/permissionList';
import { useAuth } from '../../../../hooks/useAuth';
import { combinedQuery } from './combinedQuery';
import en from '../en.json';
import de from '../de.json';
import { useShownPermissions } from '../../../../components/permissionPicker/useShownPermissions';

interface EffectivePermissionsSectionProps {
  userId: number;
}

export function EffectivePermissionsSection({ userId }: EffectivePermissionsSectionProps) {
  const { t } = useTranslations({ en, de });
  const { hasPermission } = useAuth();
  // The roles of others need their own permission; the page itself only needs `users.read`.
  const canSee = hasPermission('users.roles.manage');
  const rolesQuery = useListRoles(undefined, undefined, { enabled: canSee });
  const permissionsQuery = useListPermissions(undefined, undefined, { enabled: canSee });
  const userRolesQuery = useGetUserRoleAssignments({ path: { id: userId } }, undefined, { enabled: canSee });
  const { data: allRoles } = rolesQuery;
  const { data: allPermissions } = permissionsQuery;
  const { data: userRoles } = userRolesQuery;

  const { isLoading, error } = useDataTableQuery(combinedQuery([rolesQuery, permissionsQuery, userRolesQuery]), {
    errorMessage: { title: t('effectivePermissions.loadError') },
    resetKey: userId,
  });

  const effectivePermKeys = useMemo(() => {
    if (!allRoles || !userRoles) return new Set<string>();
    const assignedRoleIds = new Set(userRoles.map((ur) => ur.roleId));
    const keys = new Set<string>();
    for (const role of allRoles) {
      if (!assignedRoleIds.has(role.id)) continue;
      for (const rp of role.rolePermissions ?? []) {
        keys.add(rp.permissionKey);
      }
    }
    return keys;
  }, [allRoles, userRoles]);

  const isShown = useShownPermissions();
  const effectivePermissions = useMemo(
    () =>
      (allPermissions ?? []).filter((permission) => effectivePermKeys.has(permission.key) && isShown(permission.key)),
    [allPermissions, effectivePermKeys, isShown],
  );

  let body: ReactNode;
  if (!canSee) {
    return <p className="text-sm text-muted">{t('effectivePermissions.notAllowed')}</p>;
  }
  if (error) {
    body = <DataTableLoadError error={error} data-cy="effective-permissions" />;
  } else if (isLoading) {
    body = <p className="text-sm text-default-400">{t('effectivePermissions.loading')}</p>;
  } else if (![...effectivePermKeys].some(isShown)) {
    body = <p className="text-sm text-default-400">{t('effectivePermissions.empty')}</p>;
  } else {
    body = (
      <PermissionChipGroups
        permissions={effectivePermissions}
        uncategorizedLabel={t('effectivePermissions.uncategorized')}
      />
    );
  }

  return (
    <>
      <p className="text-sm text-muted mb-2">{t('effectivePermissions.caption')}</p>
      {body}
    </>
  );
}
