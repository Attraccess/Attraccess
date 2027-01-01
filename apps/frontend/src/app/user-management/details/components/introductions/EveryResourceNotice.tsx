import { useGetUserRoleAssignments, useListRoles } from '@attraccess/react-query-client';
import { StatusAlert, useTranslations } from '@attraccess/plugins-frontend-ui';
import { useAuth } from '../../../../../hooks/useAuth';
import { useRbacCatalogTranslations } from '../../../../../hooks/useRbacCatalogTranslations';
import en from './en.json';
import de from './de.json';

/** Says that a user needs no introduction at all, and through which roles, if the viewer may see roles. */
export function EveryResourceNotice({ userId, name }: Readonly<{ userId: number; name: string }>) {
  const { t } = useTranslations({ en, de });
  const { roleName } = useRbacCatalogTranslations();
  const canSeeRoles = useAuth().hasPermission('users.roles.manage');
  const roles = useListRoles(undefined, undefined, { enabled: canSeeRoles });
  const assignments = useGetUserRoleAssignments({ path: { id: userId } }, undefined, { enabled: canSeeRoles });

  const held = new Set((assignments.data ?? []).map((assignment) => assignment.roleId));
  const reasons = (roles.data ?? [])
    .filter((role) => held.has(role.id))
    .filter((role) => role.rolePermissions?.some((entry) => entry.permissionKey === 'resources.update'))
    .map(roleName);
  let reason = t('everyResource.byPermission');
  if (reasons.length === 1) reason = t('everyResource.byRole', { role: reasons[0] });
  else if (reasons.length > 1) reason = t('everyResource.byRoles', { roles: reasons.join(', ') });

  return (
    <StatusAlert status="accent" title={t('everyResource.title', { name })} data-cy="user-access-every-resource">
      {reason} {t('everyResource.listHint')}
    </StatusAlert>
  );
}
