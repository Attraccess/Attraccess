import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  SsoProvider,
  useGetOneUserById,
  useGetUserRoleAssignments,
  useListRoles,
} from '@attraccess/react-query-client';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { KeyRoundIcon } from 'lucide-react';
import { useAuth } from '../../../../../hooks/useAuth';
import { useRbacCatalogTranslations } from '../../../../../hooks/useRbacCatalogTranslations';
import { RoleEditorDrawer } from '../roles/RoleEditorDrawer';
import { TopicEntry, type TopicVariant } from './TopicEntry';
import en from '../../en.json';
import de from '../../de.json';

interface RolesTopicProps {
  userId: number;
  variant: TopicVariant;
  providersById: Map<number, SsoProvider>;
  /** `?assignRoleId=`: opens the editor with this role switched on, once. */
  roleIdToAssign?: number;
}

/** A tile has room for one long name: the automatic User role is left out next to others, the rest is counted. */
const shorten = (names: string[]) => (names.length > 1 ? `${names[0]} +${names.length - 1}` : (names[0] ?? ''));

/** The roles the user holds; the editor with switches and permissions opens on demand. */
export function RolesTopic({ userId, variant, providersById, roleIdToAssign }: Readonly<RolesTopicProps>) {
  const { t } = useTranslations({ en, de });
  const { roleName } = useRbacCatalogTranslations();
  const { hasPermission } = useAuth();
  // Roles need their own permission; the page itself only needs `users.read`.
  const canManage = hasPermission('users.roles.manage');
  const { data: user } = useGetOneUserById({ path: { id: userId } });
  const roles = useListRoles(undefined, undefined, { enabled: canManage });
  const assignments = useGetUserRoleAssignments({ path: { id: userId } }, undefined, { enabled: canManage });
  const [preselected, setPreselected] = useState(roleIdToAssign);
  const [isOpen, setIsOpen] = useState(roleIdToAssign !== undefined);
  const [, setSearchParams] = useSearchParams();
  // Used once: coming back to this page or reloading it does not open the editor again. Removed at once and not when
  // the editor closes, as a save that ends after the page was left would otherwise navigate back to it.
  useEffect(() => {
    if (roleIdToAssign === undefined) return;
    setSearchParams(
      (current) => {
        const next = new URLSearchParams(current);
        next.delete('assignRoleId');
        return next;
      },
      { replace: true },
    );
  }, [roleIdToAssign, setSearchParams]);
  // A tile has no room to name the missing permission, and could neither show nor do anything.
  if (!user || (variant === 'tile' && !canManage)) return null;

  const close = () => {
    setIsOpen(false);
    setPreselected(undefined);
  };

  const held = new Set((assignments.data ?? []).map((assignment) => assignment.roleId));
  const heldRoles = (roles.data ?? []).filter((role) => held.has(role.id));
  const others = heldRoles.filter((role) => role.key !== 'user');

  let value = t('roles.none');
  if (!canManage) value = t('roles.notAllowed');
  else if (!roles.data || !assignments.data) value = roles.isError || assignments.isError ? t('topicLoadError') : '…';
  else if (heldRoles.length > 0) {
    value =
      variant === 'tile'
        ? shorten((others.length > 0 ? others : heldRoles).map(roleName))
        : heldRoles.map(roleName).join(', ');
  }

  return (
    <>
      <TopicEntry
        variant={variant}
        icon={<KeyRoundIcon />}
        label={t('roles.title')}
        value={value}
        action={canManage ? { label: t('edit'), onPress: () => setIsOpen(true) } : undefined}
        data-cy="user-topic-roles"
      />
      {canManage && isOpen ? (
        <RoleEditorDrawer user={user} providersById={providersById} preselectedRoleId={preselected} onClose={close} />
      ) : null}
    </>
  );
}
