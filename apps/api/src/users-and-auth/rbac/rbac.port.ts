import type {
  PermissionRecord,
  RoleRecord,
  RoleWithUserCount,
  SsoRoleAssignmentTarget,
  SsoProviderAssignmentRecord,
  SsoRoleChanges,
  UserRoleRecord,
} from '@attraccess/application-models';
import type { TransactionContext } from '../../database/transaction-context';

/**
 * Roles, permissions and role assignments. Operations that take a `context` run inside the caller's unit of work and
 * see its uncommitted state; without one they use the application connection. Role reads include the permissions
 * the role grants.
 */
export interface RbacStore {
  /** Every available permission key granted to the user through any of their roles. */
  permissionKeysOf(userId: number): Promise<string[]>;
  /** The unavailable (plugin not loaded) permission keys the user's roles still grant. */
  dormantPermissionKeysOf(userId: number, context?: TransactionContext): Promise<string[]>;
  /** Those of the users whose roles grant a permission outside `allowedKeys`, unloaded plugins' keys included. */
  userIdsHoldingOtherPermissions(
    userIds: number[],
    allowedKeys: string[],
    context?: TransactionContext,
  ): Promise<number[]>;
  /** Ids of active (not deleted) users holding a role that grants the permission, while it is available. */
  userIdsWithPermission(permissionKey: string): Promise<number[]>;
  /** Like `userIdsWithPermission`, but only users who can sign in: neither deleted nor disabled. */
  activeUserIdsWithPermission(permissionKey: string): Promise<number[]>;
  /** Ids of users holding the role, neither deleted nor disabled. */
  activeUserIdsWithRole(roleKey: string, context?: TransactionContext): Promise<number[]>;
  findUserRoles(userId: number): Promise<UserRoleRecord[]>;
  userExists(userId: number): Promise<boolean>;
  /** The role alone; `withPermissions` also reads the permissions it grants. */
  findRoleByKey(
    key: string,
    context?: TransactionContext,
    options?: { withPermissions?: boolean },
  ): Promise<RoleRecord | null>;
  findRoleById(roleId: number, context?: TransactionContext): Promise<RoleRecord | null>;
  findDefaultRoles(context?: TransactionContext): Promise<RoleRecord[]>;
  roleKeyOf(roleId: number): Promise<string | null>;
  findManualAssignment(userId: number, roleId: number, context?: TransactionContext): Promise<UserRoleRecord | null>;
  addManualAssignment(userId: number, roleId: number, context?: TransactionContext): Promise<UserRoleRecord>;
  /** Removes the manual assignment. False when the user did not hold the role manually. */
  revokeManualAssignment(userId: number, roleId: number, context?: TransactionContext): Promise<boolean>;
  /**
   * True when the user holds the administrator role and no other enabled, non-deleted user does: a disabled
   * administrator cannot sign in, so it does not keep the system administrable.
   */
  isLastAdministrator(userId: number, context?: TransactionContext): Promise<boolean>;
  /** Enabled, non-deleted users whose roles together grant every available permission, ignoring the given role. */
  countAdministratorEquivalentUsers(excludeRoleId?: number, context?: TransactionContext): Promise<number>;
  /**
   * Queues behind every other change that could remove the last administrator, until the transaction ends. Take it
   * after a lock on an SSO provider, never before.
   */
  lockAdministratorGuard(context: TransactionContext): Promise<void>;
  /** Every SSO-sourced assignment of one provider, or one user's, those of soft-deleted users included. */
  findSsoProviderAssignments(
    providerType: string,
    providerId: number,
    context?: TransactionContext,
    userId?: number,
  ): Promise<SsoProviderAssignmentRecord[]>;
  /** Whether an enabled, non-deleted user holds the role through an assignment other than the excluded ones. */
  hasEnabledRoleHolder(roleId: number, excludedAssignmentIds: number[], context: TransactionContext): Promise<boolean>;
  /** Makes the assignments manual; one whose user already holds the role manually is removed instead. */
  convertToManualAssignments(assignmentIds: number[], context: TransactionContext): Promise<void>;
  removeAssignments(assignmentIds: number[], context: TransactionContext): Promise<void>;
  /**
   * Makes the user's SSO-sourced assignments of one provider match `targets`, in `scope`. A transient claim omission
   * never strips the last administrator. Changes nothing when the provider no longer exists or the user is not linked to it.
   */
  syncSsoAssignments(
    userId: number,
    targets: SsoRoleAssignmentTarget[],
    providerType: string,
    providerId: number,
    context: TransactionContext,
  ): Promise<SsoRoleChanges>;

  listRoles(): Promise<RoleRecord[]>;
  listRolesWithUserCounts(): Promise<RoleWithUserCount[]>;
  /** The available permissions, by category and key. */
  listPermissions(): Promise<PermissionRecord[]>;
  /** Keys of plugin permissions whose plugin is not loaded. */
  listUnavailablePermissionKeys(): Promise<string[]>;
  /** The subset of `keys` that are known, available permissions. */
  findKnownPermissionKeys(keys: string[]): Promise<string[]>;
  roleKeyTaken(key: string): Promise<boolean>;
  /** Creates a custom role and its permission grants atomically. */
  createRole(role: { key: string; name: string; description: string }, permissionKeys: string[]): Promise<RoleRecord>;
  updateRoleDetails(
    roleId: number,
    details: { name: string; description: string },
    context?: TransactionContext,
  ): Promise<void>;
  addRolePermissions(roleId: number, permissionKeys: string[], context: TransactionContext): Promise<void>;
  removeRolePermissions(roleId: number, permissionKeys: string[], context: TransactionContext): Promise<void>;
  /** Gives every holder of `fromRoleId` a manual assignment of `toRoleId` unless they have it. */
  reassignRoleHolders(fromRoleId: number, toRoleId: number, context: TransactionContext): Promise<void>;
  /** Deletes the role; its permission grants and assignments go with it. */
  deleteRole(roleId: number, context: TransactionContext): Promise<void>;
}

export const RBAC_STORE = Symbol.for('attraccess.users-and-auth.rbac-store');
