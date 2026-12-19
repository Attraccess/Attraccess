import { RoleRow } from './RoleRow';
import { Button, useTranslations } from '@attraccess/plugins-frontend-ui';
import {
  SsoProvider,
  UserRole,
  ApiError,
  useListRoles,
  useGetUserRoleAssignments,
  useAssignRoleToUser,
  useRevokeRoleFromUser,
  useGetUserRoleAssignmentsKey,
  User,
} from '@attraccess/react-query-client';
import { useEffect, useState } from 'react';
import { useToastMessage } from '../../../../../components/toastProvider';
import { useQueryClient } from '@tanstack/react-query';
import en from './en.json';
import de from './de.json';
import API_ERROR_TRANSLATIONS_EN from '../../../../../global-translations/api-errors.en.json';
import API_ERROR_TRANSLATIONS_DE from '../../../../../global-translations/api-errors.de.json';

// 'user' is auto-assigned to all users; 'administrator' is the initial system administrator — both are shown read-only
export const LOCKED_ROLE_KEYS = ['user', 'administrator'];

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

  const { data: allRoles, isLoading: isLoadingRoles } = useListRoles();
  const {
    data: userRoles,
    isLoading: isLoadingUserRoles,
    refetch: refetchUserRoles,
  } = useGetUserRoleAssignments({ path: { id: user.id } });

  const { mutateAsync: assignRole, isPending: isAssigning } = useAssignRoleToUser();
  const { mutateAsync: revokeRole, isPending: isRevoking } = useRevokeRoleFromUser();
  const isSaving = isAssigning || isRevoking;

  const heldRoleIds = new Set((userRoles ?? []).map((ur) => ur.roleId));
  // Administrator and User are shown (when held) but never assigned or revoked from this form.
  const lockedRoles = (allRoles ?? []).filter((r) => LOCKED_ROLE_KEYS.includes(r.key) && heldRoleIds.has(r.id));
  const manageableRoles = (allRoles ?? []).filter((r) => !LOCKED_ROLE_KEYS.includes(r.key));

  const [selectedRoleIds, setSelectedRoleIds] = useState<Set<number>>(new Set());

  useEffect(() => {
    if (userRoles) {
      const roleIds = new Set(userRoles.map((ur) => ur.roleId));
      if (
        roleIdToAssign &&
        allRoles?.some((role) => role.id === roleIdToAssign && !LOCKED_ROLE_KEYS.includes(role.key))
      ) {
        roleIds.add(roleIdToAssign);
      }
      setSelectedRoleIds(roleIds);
    }
  }, [allRoles, roleIdToAssign, userRoles]);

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
  const ssoProvidersLabel = isSsoManaged
    ? [
        ...new Set(
          allSsoAssignments.map(
            (ur) =>
              (ur.ssoProviderId ? providersById?.get(ur.ssoProviderId)?.name : undefined) ??
              (ur.ssoProviderType && ur.ssoProviderId
                ? `${ur.ssoProviderType} #${ur.ssoProviderId}`
                : t('ssoManaged.providerFallback')),
          ),
        ),
      ].join(', ')
    : t('ssoManaged.providerFallback');

  // A role the user got from SSO cannot be switched off here; manual-only or unheld roles stay editable.
  const isRoleLocked = (roleId: number) => ssoAssignmentsByRoleId.has(roleId);
  const hasEditableRow = manageableRoles.some((r) => !isRoleLocked(r.id));

  const handleRoleToggle = (roleId: number) => (checked: boolean) => {
    setSelectedRoleIds((prev) => {
      const next = new Set(prev);
      if (checked) next.add(roleId);
      else next.delete(roleId);
      return next;
    });
  };

  const handleSave = async () => {
    if (!hasEditableRow) return;

    const currentRoleIds = new Set((userRoles ?? []).map((ur) => ur.roleId));

    const editableIds = new Set(manageableRoles.filter((r) => !isRoleLocked(r.id)).map((r) => r.id));
    const toAssign = [...selectedRoleIds].filter((id) => editableIds.has(id) && !currentRoleIds.has(id));
    const toRevoke = [...currentRoleIds].filter((id) => editableIds.has(id) && !selectedRoleIds.has(id));

    const results = await Promise.allSettled([
      ...toAssign.map((roleId) => assignRole({ path: { id: user.id }, body: { roleId } })),
      ...toRevoke.map((roleId) => revokeRole({ path: { id: user.id, roleId } })),
    ]);

    // Always refetch so the UI reflects the true server state, even on partial failure.
    await queryClient.invalidateQueries({ queryKey: [useGetUserRoleAssignmentsKey] });

    const failures = results.filter((r) => r.status === 'rejected');
    if (failures.length > 0) {
      // When every change failed the refetched list is unchanged, so the selection effect does not run:
      // reset the switches to the server state by hand.
      const { data: serverRoles } = await refetchUserRoles();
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

  if (isLoadingRoles || isLoadingUserRoles) {
    return (
      <div className="flex justify-center p-4" data-cy="user-permission-form-loading">
        Loading permissions...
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
            onChange={() => undefined}
          />
        ))}
        {manageableRoles.map((role) => (
          <RoleRow
            key={role.id}
            role={role}
            isSelected={selectedRoleIds.has(role.id)}
            isDisabled={isRoleLocked(role.id)}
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
          isDisabled={!hasEditableRow}
          data-cy="user-permission-form-save-button"
        >
          {t('actions.save')}
        </Button>
      </div>
    </div>
  );
}
