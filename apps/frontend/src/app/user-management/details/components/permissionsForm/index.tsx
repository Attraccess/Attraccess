import { RoleRow } from './RoleRow';
import { Button, DataTableLoadError, useDataTableQuery, useTranslations } from '@attraccess/plugins-frontend-ui';
import {
  SsoProvider,
  UserRole,
  ApiError,
  useListRoles,
  useGetUserRoleAssignments,
  useAssignRoleToUser,
  useRevokeRoleFromUser,
  useGetUserRoleAssignmentsKey,
  UseGetUserRoleAssignmentsKeyFn,
  User,
} from '@attraccess/react-query-client';
import { useEffect, useRef, useState } from 'react';
import { useAuth } from '../../../../../hooks/useAuth';
import { useToastMessage } from '../../../../../components/toastProvider';
import { useQueryClient } from '@tanstack/react-query';
import { getSsoProvidersLabel } from './getSsoProvidersLabel';
import en from './en.json';
import de from './de.json';
import API_ERROR_TRANSLATIONS_EN from '../../../../../global-translations/api-errors.en.json';
import API_ERROR_TRANSLATIONS_DE from '../../../../../global-translations/api-errors.de.json';

// 'user' is auto-assigned to new users; 'administrator' is the initial system administrator — both are shown read-only
const LOCKED_ROLE_KEYS = ['user', 'administrator'];

export interface UserPermissionFormProps {
  user: User;
  providersById?: Map<number, SsoProvider>;
  roleIdToAssign?: number;
}

export function UserPermissionForm({ user, providersById, roleIdToAssign }: UserPermissionFormProps) {
  const { t, tExists } = useTranslations({
    en: { ...en, api: API_ERROR_TRANSLATIONS_EN },
    de: { ...de, api: API_ERROR_TRANSLATIONS_DE },
  });
  const toast = useToastMessage();
  const queryClient = useQueryClient();

  const { hasPermission } = useAuth();
  // Roles need their own permission; the page itself only needs `users.read`.
  const canManage = hasPermission('users.roles.manage');
  const rolesQuery = useListRoles(undefined, undefined, { enabled: canManage });
  const userRolesQuery = useGetUserRoleAssignments({ path: { id: user.id } }, undefined, { enabled: canManage });
  const { data: allRoles } = rolesQuery;
  const { data: userRoles } = userRolesQuery;
  // Only what has no data blocks the form: a failed refresh keeps it usable.
  const missing = [rolesQuery, userRolesQuery].filter((query) => query.data === undefined);
  const { isLoading, error: loadError } = useDataTableQuery(
    {
      data: missing.length ? undefined : true,
      error: missing.find((query) => query.error)?.error,
      isError: missing.some((query) => query.isError),
      isLoading: missing.some((query) => query.isLoading),
      isPaused: missing.some((query) => query.isPaused),
      refetch: () => missing.filter((query) => query.isError).forEach((query) => void query.refetch()),
    },
    { errorMessage: { title: t('loadError') }, resetKey: user.id },
  );

  const { mutateAsync: assignRole, isPending: isAssigning } = useAssignRoleToUser();
  const { mutateAsync: revokeRole, isPending: isRevoking } = useRevokeRoleFromUser();
  const isSaving = isAssigning || isRevoking;

  const heldRoleIds = new Set((userRoles ?? []).map((ur) => ur.roleId));
  // Administrator and User are shown (when held) but never assigned or revoked from this form.
  const lockedRoles = (allRoles ?? []).filter((r) => LOCKED_ROLE_KEYS.includes(r.key) && heldRoleIds.has(r.id));
  const manageableRoles = (allRoles ?? []).filter((r) => !LOCKED_ROLE_KEYS.includes(r.key));

  const [selectedRoleIds, setSelectedRoleIds] = useState<Set<number>>(new Set());
  // The ?assignRoleId= preselect lasts until the first save; resets after that show the server state only.
  const consumedPreselectRef = useRef<string | undefined>(undefined);
  const preselectKey = `${user.id}:${roleIdToAssign}`;

  useEffect(() => {
    if (userRoles) {
      const roleIds = new Set(userRoles.map((ur) => ur.roleId));
      if (
        roleIdToAssign &&
        consumedPreselectRef.current !== preselectKey &&
        allRoles?.some((role) => role.id === roleIdToAssign && !LOCKED_ROLE_KEYS.includes(role.key))
      ) {
        roleIds.add(roleIdToAssign);
      }
      setSelectedRoleIds(roleIds);
    }
  }, [allRoles, preselectKey, roleIdToAssign, userRoles]);

  // SSO assignments grouped by role ID for quick lookup
  const ssoAssignmentsByRoleId = new Map<number, UserRole[]>();
  for (const ur of userRoles ?? []) {
    if (ur.source !== 'sso') continue;
    const existing = ssoAssignmentsByRoleId.get(ur.roleId) ?? [];
    existing.push(ur);
    ssoAssignmentsByRoleId.set(ur.roleId, existing);
  }
  const allSsoAssignments = [...ssoAssignmentsByRoleId.values()].flat();
  const isSsoManaged = allSsoAssignments.length > 0;
  const ssoProvidersLabel = getSsoProvidersLabel(allSsoAssignments, providersById, t('ssoManaged.providerFallback'));

  // A role the user got from SSO cannot be switched off here; manual-only or unheld roles stay editable.
  const isSsoGranted = (roleId: number) => ssoAssignmentsByRoleId.has(roleId);
  const editableRoleIds = new Set(manageableRoles.filter((r) => !isSsoGranted(r.id)).map((r) => r.id));
  // Without the user's current roles a save could not tell what to assign or revoke.
  const canSave = userRoles !== undefined && editableRoleIds.size > 0;

  const handleRoleToggle = (roleId: number) => (checked: boolean) => {
    setSelectedRoleIds((prev) => {
      const next = new Set(prev);
      if (checked) next.add(roleId);
      else next.delete(roleId);
      return next;
    });
  };

  const handleSave = async () => {
    if (!canSave) return;
    consumedPreselectRef.current = preselectKey;

    const toAssign = [...selectedRoleIds].filter((id) => editableRoleIds.has(id) && !heldRoleIds.has(id));
    const toRevoke = [...heldRoleIds].filter((id) => editableRoleIds.has(id) && !selectedRoleIds.has(id));

    const results = await Promise.allSettled([
      ...toAssign.map((roleId) => assignRole({ path: { id: user.id }, body: { roleId } })),
      ...toRevoke.map((roleId) => revokeRole({ path: { id: user.id, roleId } })),
    ]);

    // Always refetch so the UI reflects the true server state, even on partial failure.
    await queryClient.invalidateQueries({ queryKey: [useGetUserRoleAssignmentsKey] });

    const failures = results.filter((r) => r.status === 'rejected');
    if (failures.length > 0) {
      // When every change failed, react-query keeps the same data reference for the refetched list, so the
      // selection effect does not run: reset the switches to the server state (just refetched above) by hand.
      const serverRoles = queryClient.getQueryData<UserRole[]>(
        UseGetUserRoleAssignmentsKeyFn({ path: { id: user.id } }),
      );
      if (serverRoles) setSelectedRoleIds(new Set(serverRoles.map((ur) => ur.roleId)));
      toast.apiError({
        error: (failures[0] as PromiseRejectedResult).reason as ApiError,
        t,
        tExists,
        baseTranslationKey: 'api',
        fallbackKey: 'generic',
      });
    } else {
      toast.success({ title: t('messages.updated') });
    }
  };

  if (!canManage) {
    return <p className="text-sm text-muted">{t('notAllowed')}</p>;
  }

  if (loadError) {
    return <DataTableLoadError error={loadError} data-cy="user-permission-form" />;
  }

  if (isLoading) {
    return (
      <div className="flex justify-center p-4" data-cy="user-permission-form-loading">
        {t('loading')}
      </div>
    );
  }

  return (
    <div className="w-full flex flex-col gap-4" data-cy="user-permission-form-section">
      {isSsoManaged ? (
        <div
          className="rounded-md border border-warning-200 bg-warning-50 px-3 py-2 text-warning-700"
          data-cy="user-permission-form-sso-managed"
        >
          <p className="text-sm font-semibold">{t('ssoManaged.title')}</p>
          <p className="text-sm">{t('ssoManaged.description', { providers: ssoProvidersLabel })}</p>
        </div>
      ) : null}

      <div className="flex flex-col gap-3">
        {lockedRoles.map((role) => (
          <RoleRow
            key={role.id}
            role={role}
            isSelected
            isDisabled
            lockedReason={t(`lockedReason.${role.key}`)}
            ssoAssignments={ssoAssignmentsByRoleId.get(role.id) ?? []}
            providersById={providersById}
          />
        ))}
        {manageableRoles.map((role) => (
          <RoleRow
            key={role.id}
            role={role}
            isSelected={selectedRoleIds.has(role.id)}
            isDisabled={isSsoGranted(role.id)}
            ssoAssignments={ssoAssignmentsByRoleId.get(role.id) ?? []}
            providersById={providersById}
            onChange={handleRoleToggle(role.id)}
          />
        ))}
      </div>

      <div className="flex w-full justify-end">
        <Button
          variant="primary"
          onPress={handleSave}
          isPending={isSaving}
          isDisabled={!canSave}
          data-cy="user-permission-form-save-button"
        >
          {t('actions.save')}
        </Button>
      </div>
    </div>
  );
}
