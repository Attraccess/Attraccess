import { useState } from 'react';
import {
  ApiError,
  SsoProvider,
  UseUserResourceAccessGetKeyFn,
  useAssignRoleToUser,
  useGetUserRoleAssignments,
  useGetUserRoleAssignmentsKey,
  useListPermissions,
  useListRoles,
  User,
  UserRole,
  useRevokeRoleFromUser,
} from '@attraccess/react-query-client';
import { useQueryClient } from '@tanstack/react-query';
import {
  Button,
  DataTableLoadError,
  StatusAlert,
  useDataTableQuery,
  useTranslations,
} from '@attraccess/plugins-frontend-ui';
import { formatUserDisplayName } from '@attraccess/shared';
import { useToastMessage } from '../../../../../components/toastProvider';
import { useAuth } from '../../../../../hooks/useAuth';
import { useSingleFlight } from '../../../../../hooks/useSingleFlight';
import API_ERROR_TRANSLATIONS_EN from '../../../../../global-translations/api-errors.en.json';
import API_ERROR_TRANSLATIONS_DE from '../../../../../global-translations/api-errors.de.json';
import { combinedQuery } from '../combinedQuery';
import { UserSheet } from '../UserSheet';
import { getSsoProvidersLabel } from './getSsoProvidersLabel';
import { RolePermissionsOverview } from './RolePermissionsOverview';
import { RoleRow } from './RoleRow';
import en from './en.json';
import de from './de.json';

// 'user' is auto-assigned to new users; 'administrator' is the initial system administrator — both are shown read-only
const LOCKED_ROLE_KEYS = ['user', 'administrator'];

interface RoleEditorDrawerProps {
  user: User;
  providersById?: Map<number, SsoProvider>;
  /** Switched on, unsaved, when the editor opens (`?assignRoleId=`). */
  preselectedRoleId?: number;
  onClose: () => void;
}

/** The roles of one user as switches, and next to them what the switched-on roles allow. Mount only while open. */
export function RoleEditorDrawer(props: Readonly<RoleEditorDrawerProps>) {
  const { user, providersById, preselectedRoleId, onClose } = props;
  const { t, tExists } = useTranslations({
    en: { ...en, api: API_ERROR_TRANSLATIONS_EN },
    de: { ...de, api: API_ERROR_TRANSLATIONS_DE },
  });
  const toast = useToastMessage();
  const queryClient = useQueryClient();
  const { user: me, hasPermissionKey } = useAuth();
  const isSelf = me?.id === user.id;

  const rolesQuery = useListRoles();
  const permissionsQuery = useListPermissions();
  const userRolesQuery = useGetUserRoleAssignments({ path: { id: user.id } });
  const allRoles = rolesQuery.data;
  const userRoles = userRolesQuery.data;
  const { isLoading, error: loadError } = useDataTableQuery(
    combinedQuery([rolesQuery, permissionsQuery, userRolesQuery]),
    { errorMessage: { title: t('loadError') }, resetKey: user.id },
  );

  const { mutateAsync: assignRole } = useAssignRoleToUser();
  const { mutateAsync: revokeRole } = useRevokeRoleFromUser();
  const once = useSingleFlight();
  // Until the assignments are read again: a save from the old ones would repeat what is done already.
  const [isSaving, setIsSaving] = useState(false);

  // Switches the viewer moved; every other one shows what the server says.
  const [changes, setChanges] = useState<ReadonlyMap<number, boolean>>(
    () => new Map(preselectedRoleId ? [[preselectedRoleId, true]] : []),
  );

  const heldRoleIds = new Set((userRoles ?? []).map((ur) => ur.roleId));
  const ssoAssignmentsByRoleId = new Map<number, UserRole[]>();
  for (const ur of userRoles ?? []) {
    if (ur.source !== 'sso') continue;
    ssoAssignmentsByRoleId.set(ur.roleId, [...(ssoAssignmentsByRoleId.get(ur.roleId) ?? []), ur]);
  }
  const allSsoAssignments = [...ssoAssignmentsByRoleId.values()].flat();

  /** Why this role cannot be switched here, or undefined when it can. */
  const lockReason = (role: NonNullable<typeof allRoles>[number]): string | undefined => {
    if (LOCKED_ROLE_KEYS.includes(role.key)) return t(`lockedReason.${role.key}`);
    if (ssoAssignmentsByRoleId.has(role.id)) return t('lockedReason.sso');
    // The server refuses both giving and taking away a role that holds more than the viewer does.
    if (role.rolePermissions?.some((rp) => !hasPermissionKey(rp.permissionKey))) {
      return t(heldRoleIds.has(role.id) ? 'lockedReason.notYoursHeld' : 'lockedReason.notYours');
    }
    return undefined;
  };

  // Administrator and User are listed only when held: they are never given or taken here.
  const shownRoles = (allRoles ?? [])
    .filter((role) => !LOCKED_ROLE_KEYS.includes(role.key) || heldRoleIds.has(role.id))
    .sort((a, b) => Number(!LOCKED_ROLE_KEYS.includes(a.key)) - Number(!LOCKED_ROLE_KEYS.includes(b.key)));
  const editable = new Set(
    isSelf ? [] : shownRoles.filter((role) => lockReason(role) === undefined).map((role) => role.id),
  );
  const isSelected = (roleId: number) =>
    editable.has(roleId) ? (changes.get(roleId) ?? heldRoleIds.has(roleId)) : heldRoleIds.has(roleId);
  // Without the user's current roles a save could not tell what to assign or revoke.
  const canSave = userRoles !== undefined && editable.size > 0;

  const toggle = (roleId: number) => (checked: boolean) => setChanges((prev) => new Map(prev).set(roleId, checked));

  const save = async () => {
    if (!canSave) return;
    setIsSaving(true);
    const toAssign = [...editable].filter((id) => isSelected(id) && !heldRoleIds.has(id));
    const toRevoke = [...editable].filter((id) => !isSelected(id) && heldRoleIds.has(id));

    const results = await Promise.allSettled([
      ...toAssign.map((roleId) => assignRole({ path: { id: user.id }, body: { roleId } })),
      ...toRevoke.map((roleId) => revokeRole({ path: { id: user.id, roleId } })),
    ]);

    // Always refetch so the UI reflects the true server state, even on partial failure.
    await queryClient.invalidateQueries({ queryKey: [useGetUserRoleAssignmentsKey] });
    setChanges(new Map());
    setIsSaving(false);
    // A role can give, or take away, the use of every resource.
    void queryClient.invalidateQueries({ queryKey: UseUserResourceAccessGetKeyFn({ path: { userId: user.id } }) });

    const failure = results.find((result) => result.status === 'rejected');
    if (failure) {
      toast.apiError({
        error: (failure as PromiseRejectedResult).reason as ApiError,
        t,
        tExists,
        baseTranslationKey: 'api',
        fallbackKey: 'generic',
      });
    } else {
      toast.success({ title: t('messages.updated') });
      onClose();
    }
  };

  let body;
  if (loadError) {
    body = <DataTableLoadError error={loadError} data-cy="user-permission-form" />;
  } else if (isLoading) {
    body = (
      <p className="text-sm text-muted" data-cy="user-permission-form-loading">
        {t('loading')}
      </p>
    );
  } else {
    body = (
      <div className="@container" data-cy="user-permission-form-section">
        <div className="grid grid-cols-1 items-start gap-6 @2xl:grid-cols-2">
          <section className="flex min-w-0 flex-col">
            <h3 className="font-semibold">{t('roles')}</h3>
            {isSelf ? (
              <p className="text-sm text-muted" data-cy="user-permission-form-self">
                {t('ownAccount')}
              </p>
            ) : null}
            {allSsoAssignments.length > 0 ? (
              <div className="mt-2">
                <StatusAlert status="warning" title={t('ssoManaged.title')} data-cy="user-permission-form-sso-managed">
                  {t('ssoManaged.description', {
                    providers: getSsoProvidersLabel(allSsoAssignments, providersById, t('ssoManaged.providerFallback')),
                  })}
                </StatusAlert>
              </div>
            ) : null}
            {shownRoles.map((role) => (
              <RoleRow
                key={role.id}
                role={role}
                isSelected={isSelected(role.id)}
                isDisabled={isSaving || !editable.has(role.id)}
                lockedReason={isSelf ? undefined : lockReason(role)}
                ssoAssignments={ssoAssignmentsByRoleId.get(role.id) ?? []}
                providersById={providersById}
                onChange={editable.has(role.id) ? toggle(role.id) : undefined}
              />
            ))}
          </section>
          <RolePermissionsOverview
            permissions={permissionsQuery.data ?? []}
            isEditable={canSave}
            roles={(allRoles ?? []).filter((role) => isSelected(role.id))}
          />
        </div>
      </div>
    );
  }

  return (
    <UserSheet
      isOpen
      isWide
      onClose={() => !isSaving && onClose()}
      title={t('drawerTitle', { name: formatUserDisplayName(user) })}
      footer={
        <>
          <Button variant="secondary" onPress={onClose} isDisabled={isSaving}>
            {t(isSelf ? 'actions.close' : 'actions.cancel')}
          </Button>
          {isSelf || loadError || isLoading ? null : (
            <Button
              variant="primary"
              onPress={() => once(save)}
              isPending={isSaving}
              isDisabled={!canSave}
              data-cy="user-permission-form-save-button"
            >
              {t('actions.save')}
            </Button>
          )}
        </>
      }
    >
      {body}
    </UserSheet>
  );
}
