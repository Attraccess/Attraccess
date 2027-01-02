import {
  type PermissionRecord,
  type RoleRecord,
  type RoleWithUserCount,
  type SsoRoleChanges,
  type UserRoleRecord,
  UserRoleSource,
} from '@attraccess/application-models';
import {
  Inject,
  Injectable,
  Logger,
  Optional,
  ConflictException,
  ForbiddenException,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { EventEmitter2, OnEvent } from '@nestjs/event-emitter';
import { type Redis } from 'ioredis';
import { VALKEY_CLIENT } from '../../valkey/valkey.module';
import { describeValkeyError } from '../../valkey/valkey-outage-logging';
import { AUDIT_RECORDER, AuditOrigin, AuditRecorder } from '../../audit/recorder/audit-event';
import type { TransactionContext } from '../../database/transaction-context';
import { UNIT_OF_WORK, type UnitOfWork } from '../../database/unit-of-work';
import { roleAuditEvent } from './role-audit';
import {
  AUTHORIZATION_CACHE_INVALIDATION_CHANNEL,
  authorizationCacheInvalidationSource,
} from './authorization-cache-invalidation';
import { UserPermissionsChangedEvent } from './events/user-permissions-changed.event';
import { UserNotFoundException } from '../../exceptions/user.notFound.exception';
import { CreateRoleDto } from './dtos/create-role.dto';
import { UpdateRoleDto } from './dtos/update-role.dto';
import { RBAC_STORE, type RbacStore } from './rbac.port';
import type { SsoRoleActor } from './sso-provider-roles.service';

@Injectable()
export class RbacService {
  constructor(
    @Inject(RBAC_STORE) protected readonly store: RbacStore,
    @Inject(UNIT_OF_WORK) protected readonly uow: UnitOfWork,
    protected readonly eventEmitter: EventEmitter2,
    // optional: Valkey is an optional deployment component; the service works without a cache
    @Optional() @Inject(VALKEY_CLIENT) protected readonly valkeyClient: Redis | null,
    @Inject(AUDIT_RECORDER) protected readonly audit: AuditRecorder,
  ) {}

  protected readonly logger = new Logger(RbacService.name);

  // ponytail: TTL cache — local invalidation keeps single-instance latency low; TTL bounds staleness
  // in multi-instance Postgres deployments where a role change on another instance won't invalidate here.
  protected readonly CACHE_TTL_MS = 30_000;

  protected readonly MAX_CACHE_SIZE = 1_000;

  protected readonly permissionsCache = new Map<number, { permissions: Set<string>; ts: number }>();

  protected async permissionsChanged(userId?: number): Promise<void> {
    this.eventEmitter.emit(UserPermissionsChangedEvent.EVENT_NAME, new UserPermissionsChangedEvent(userId));
    if (!this.valkeyClient) {
      return;
    }
    try {
      await this.valkeyClient.publish(
        AUTHORIZATION_CACHE_INVALIDATION_CHANNEL,
        JSON.stringify({ source: authorizationCacheInvalidationSource, userId }),
      );
    } catch (error) {
      this.logger.error(`Failed to publish authorization cache invalidation (${describeValkeyError(error)})`);
    }
  }

  /**
   * Also fires for invalidations published by other instances (usage-access-cache re-emits them locally), so a
   * permission change or a plugin key changing availability elsewhere does not wait for the cache TTL here.
   */
  @OnEvent(UserPermissionsChangedEvent.EVENT_NAME)
  onPermissionsChanged(event: UserPermissionsChangedEvent): void {
    if (event.userId === undefined) this.permissionsCache.clear();
    else this.permissionsCache.delete(event.userId);
  }

  /** Drops every cached permission set, here and on other instances (e.g. plugin keys changed availability). */
  async invalidateAllPermissions(): Promise<void> {
    this.permissionsCache.clear();
    await this.permissionsChanged();
  }

  /**
   * Keys of plugins that are not loaded. Their grants stay in role_permission and api_token_permission, but they are
   * hidden from every catalog, grant nothing, and survive edits made by clients that cannot see them.
   */
  async getUnavailablePermissionKeys(): Promise<Set<string>> {
    return new Set(await this.store.listUnavailablePermissionKeys());
  }

  /** The role with its grants of unavailable plugin keys left out, as clients see it. */
  protected withoutUnavailable<T extends RoleRecord>(role: T, unavailable: Set<string>): T {
    if (unavailable.size === 0 || !role.rolePermissions) return role;
    return { ...role, rolePermissions: role.rolePermissions.filter((rp) => !unavailable.has(rp.permissionKey)) };
  }

  /**
   * The keys an actor may grant or revoke: their effective permissions plus the unavailable plugin keys their own
   * roles hold. Roles keep grants of unavailable keys and those apply again once the plugin loads, so the "cannot
   * grant what you don't have" rule must cover them; otherwise anyone could hand out a dormant `matter.*` grant while
   * Matter is not loaded. An API token or MCP grant adds only the dormant keys inside its own scope, which it keeps
   * like role grants.
   */
  async getGrantCeiling(
    actor: {
      id: number;
      effectivePermissions?: Set<string>;
      authenticationMethod?: string;
      permissionScope?: readonly string[];
    },
    context?: TransactionContext,
  ): Promise<Set<string>> {
    const ceiling = new Set(actor.effectivePermissions ?? []);
    const scoped = actor.authenticationMethod === 'api-token' || actor.authenticationMethod === 'mcp-oauth';
    const scope = new Set(actor.permissionScope ?? []);
    for (const key of await this.store.dormantPermissionKeysOf(actor.id, context)) {
      if (!scoped || scope.has(key)) ceiling.add(key);
    }
    return ceiling;
  }

  /**
   * Refuses control over an account that holds any permission the actor lacks (setting its password or email, deleting
   * it), so nobody can take over an account stronger than their own. Dormant plugin permissions count on both sides
   * and a token or MCP grant is measured by its own scope. Only a signed-in session may act on its own account here:
   * a token could otherwise take over its owner. The refusal never names the missing permissions.
   */
  async assertMayControlAccount(
    actor: {
      id: number;
      effectivePermissions?: Set<string>;
      authenticationMethod?: string;
      permissionScope?: readonly string[];
    },
    targetId: number,
  ): Promise<void> {
    if (actor.id === targetId) {
      if (actor.authenticationMethod === 'session') return;
      throw new ForbiddenException('UserPermissionsExceedYourOwn');
    }
    if ((await this.findAccountsExceeding(actor, [targetId])).size > 0) {
      throw new ForbiddenException('UserPermissionsExceedYourOwn');
    }
  }

  /** Those of the accounts that hold a permission the actor lacks, unloaded plugins included. Never from the cache. */
  async findAccountsExceeding(
    actor: {
      id: number;
      effectivePermissions?: Set<string>;
      authenticationMethod?: string;
      permissionScope?: readonly string[];
    },
    targetIds: number[],
    context?: TransactionContext,
  ): Promise<Set<number>> {
    const ceiling = await this.getGrantCeiling(actor, context);
    return new Set(await this.store.userIdsHoldingOtherPermissions(targetIds, [...ceiling], context));
  }

  /** What decides whether the actor may remove roles that came from an SSO provider. */
  async ssoRoleActor(actor: { id: number; effectivePermissions?: Set<string> }): Promise<SsoRoleActor> {
    return {
      id: actor.id,
      canManageRoles: actor.effectivePermissions?.has('users.roles.manage') ?? false,
      ceiling: await this.getGrantCeiling(actor),
    };
  }

  async getEffectivePermissions(userId: number, bypassCache = false): Promise<Set<string>> {
    const entry = this.permissionsCache.get(userId);
    if (!bypassCache && entry && Date.now() - entry.ts < this.CACHE_TTL_MS) return new Set(entry.permissions);

    // unavailable plugin keys grant nothing while their plugin is not loaded
    const permissions = new Set(await this.store.permissionKeysOf(userId));
    // FIFO eviction: drop the oldest entry when the cache is full
    if (this.permissionsCache.size >= this.MAX_CACHE_SIZE) {
      const oldestKey = this.permissionsCache.keys().next().value;
      this.permissionsCache.delete(oldestKey);
    }
    this.permissionsCache.set(userId, { permissions, ts: Date.now() });
    return new Set(permissions);
  }

  async getUserRoles(userId: number): Promise<UserRoleRecord[]> {
    return this.store.findUserRoles(userId);
  }

  async isLastAdministrator(userId: number, context?: TransactionContext): Promise<boolean> {
    return this.store.isLastAdministrator(userId, context);
  }

  async getUserIdsWithPermission(permissionKey: string): Promise<number[]> {
    return this.store.userIdsWithPermission(permissionKey);
  }

  /** Like {@link getUserIdsWithPermission}, without disabled accounts. */
  async getActiveUserIdsWithPermission(permissionKey: string): Promise<number[]> {
    return this.store.activeUserIdsWithPermission(permissionKey);
  }

  /**
   * Who can fix something that needs `permissionKey` (ATT-1164): users who can sign in and hold it, or, when nobody
   * does, users who can sign in and hold the administrator role.
   */
  async getActiveFixerIds(permissionKey: string): Promise<number[]> {
    const holders = await this.store.activeUserIdsWithPermission(permissionKey);
    if (holders.length > 0) return holders;
    return this.store.activeUserIdsWithRole('administrator');
  }

  async syncSsoRoles(
    userId: number,
    roles: Array<{ roleKey: string; externalValue?: string | null }>,
    ssoProviderType: string,
    ssoProviderId: number,
    context?: TransactionContext,
  ): Promise<SsoRoleChanges> {
    const sync = (scope: TransactionContext) =>
      this.store.syncSsoAssignments(userId, roles, ssoProviderType, ssoProviderId, scope);
    // In a caller's transaction nothing is committed yet: the caller invalidates permissions afterwards.
    if (context) return sync(context);
    const changes = await this.uow.run(sync);
    // Periodic session re-syncs usually find no delta; skip invalidation fan-out for those.
    if (changes.added.length + changes.removed.length + changes.updated.length > 0) {
      this.permissionsCache.delete(userId);
      await this.permissionsChanged(userId);
    }
    return changes;
  }

  async assignRoleByKey(userId: number, roleKey: string, context?: TransactionContext): Promise<UserRoleRecord | null> {
    const role = await this.store.findRoleByKey(roleKey, context);
    if (!role) return null;
    const existing = await this.store.findManualAssignment(userId, role.id, context);
    if (existing) return existing;
    const result = await this.store.addManualAssignment(userId, role.id, context);
    if (!context) {
      this.permissionsCache.delete(userId);
      await this.permissionsChanged(userId);
    }
    return result;
  }

  async assignDefaultRoles(userId: number, context?: TransactionContext): Promise<void> {
    for (const role of await this.store.findDefaultRoles(context)) {
      if (!(await this.store.findManualAssignment(userId, role.id, context))) {
        await this.store.addManualAssignment(userId, role.id, context);
      }
    }
    if (!context) {
      this.permissionsCache.delete(userId);
      await this.permissionsChanged(userId);
    }
  }

  /** Whether there is such a user; deleted users count as unknown. */
  async userExists(userId: number): Promise<boolean> {
    return this.store.userExists(userId);
  }

  async assignRole(userId: number, roleId: number, actorPermissions: Set<string>): Promise<UserRoleRecord> {
    if (!(await this.store.userExists(userId))) throw new UserNotFoundException(userId);

    const role = await this.store.findRoleById(roleId);

    if (!role) {
      throw new NotFoundException(`Role ${roleId} not found`);
    }

    // cannot-grant-what-you-don't-have: actor must hold every permission the role grants, dormant grants of
    // unavailable plugin keys included (callers pass getGrantCeiling)
    const missing = this.permissionKeysOf(role).filter((k) => !actorPermissions.has(k));
    if (missing.length > 0) {
      throw new ForbiddenException('You cannot grant a role whose permissions exceed your own');
    }

    const existing = await this.store.findManualAssignment(userId, roleId);
    if (existing) {
      return existing;
    }

    const saved = await this.store.addManualAssignment(userId, roleId);
    this.permissionsCache.delete(userId);
    await this.permissionsChanged(userId);
    return saved;
  }

  async revokeRole(userId: number, roleId: number, actorPermissions: Set<string>): Promise<void> {
    if (!(await this.store.userExists(userId))) throw new UserNotFoundException(userId);

    const role = await this.store.findRoleById(roleId);
    if (!role) {
      throw new NotFoundException(`Role ${roleId} not found`);
    }

    // cannot-revoke-what-you-don't-have: actor must hold every permission the role grants
    const missing = this.permissionKeysOf(role).filter((k) => !actorPermissions.has(k));
    if (missing.length > 0) {
      throw new ForbiddenException('You cannot revoke a role whose permissions exceed your own');
    }

    if (role.key === 'administrator') {
      // ponytail: wrap count+delete in a unit of work to close the TOCTOU race where two concurrent
      // revocations could both see administratorCount=2, both pass the guard, and both proceed to delete
      await this.uow.run(async (scope) => {
        // Counts enabled administrators only: removing the role from the last one who can sign in locks everyone out.
        // A user who also holds the role through SSO stays an administrator, so their manual assignment may go.
        // The SSO assignments cannot change meanwhile: their sync takes the same administrator-guard lock.
        if ((await this.store.isLastAdministrator(userId, scope)) && !(await this.holdsRoleOtherwise(userId, roleId))) {
          throw new ForbiddenException('Cannot remove the last administrator from the system');
        }
        if (!(await this.store.revokeManualAssignment(userId, roleId, scope))) {
          throw new ConflictException(
            'Role is not manually assigned to this user and cannot be revoked via this endpoint',
          );
        }
      });
      this.permissionsCache.delete(userId);
      await this.permissionsChanged(userId);
      return;
    }

    if (!(await this.store.revokeManualAssignment(userId, roleId))) {
      throw new ConflictException('Role is not manually assigned to this user and cannot be revoked via this endpoint');
    }
    this.permissionsCache.delete(userId);
    await this.permissionsChanged(userId);
  }

  /** Whether the user holds the role through an assignment other than the manual one (e.g. SSO). */
  private async holdsRoleOtherwise(userId: number, roleId: number): Promise<boolean> {
    return (await this.store.findUserRoles(userId)).some(
      (assignment) => assignment.roleId === roleId && assignment.source !== UserRoleSource.MANUAL,
    );
  }

  /** Ceiling checks pass `includeUnavailable`: they must see dormant grants of unavailable plugin keys. */
  async getRoles(includeUnavailable = false): Promise<RoleRecord[]> {
    const roles = await this.store.listRoles();
    if (includeUnavailable) return roles;
    const unavailable = await this.getUnavailablePermissionKeys();
    return roles.map((role) => this.withoutUnavailable(role, unavailable));
  }

  async getRoleKey(roleId: number): Promise<string | null> {
    return this.store.roleKeyOf(roleId);
  }

  async getRolesWithUsage(): Promise<RoleWithUserCount[]> {
    const roles = await this.store.listRolesWithUserCounts();
    const unavailable = await this.getUnavailablePermissionKeys();
    return roles.map((role) => this.withoutUnavailable(role, unavailable));
  }

  // only available keys can be granted; an unavailable plugin key is reported as unknown, like it looks to clients
  protected async resolvePermissionKeys(keys: string[]): Promise<string[]> {
    const unique = [...new Set(keys)];
    if (unique.length === 0) return [];
    const found = await this.store.findKnownPermissionKeys(unique);
    if (found.length !== unique.length) {
      const known = new Set(found);
      const unknown = unique.filter((k) => !known.has(k));
      throw new BadRequestException(`Unknown permission keys: ${unknown.join(', ')}`);
    }
    return unique;
  }

  async getPermissions(): Promise<PermissionRecord[]> {
    return this.store.listPermissions();
  }

  protected permissionKeysOf(role: RoleRecord): string[] {
    return (role.rolePermissions ?? []).map((rp) => rp.permissionKey);
  }

  protected async generateRoleKey(name: string): Promise<string> {
    const base =
      name
        .toLowerCase()
        .trim()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-/, '')
        .replace(/-$/, '')
        .slice(0, 80) || 'role';
    let candidate = base;
    for (let suffix = 2; await this.store.roleKeyTaken(candidate); suffix++) {
      candidate = `${base}-${suffix}`;
    }
    return candidate;
  }

  async createRole(dto: CreateRoleDto, actorPermissions: Set<string>, origin: AuditOrigin): Promise<RoleRecord> {
    const permissionKeys = await this.resolvePermissionKeys(dto.permissionKeys ?? []);
    this.assertActorHolds(actorPermissions, permissionKeys, 'grant');

    const created = await this.store.createRole(
      {
        key: await this.generateRoleKey(dto.name),
        name: dto.name.trim(),
        description: dto.description?.trim() ?? '',
      },
      permissionKeys,
    );
    await this.audit.record(roleAuditEvent('role_created', created, origin));
    return created;
  }

  async updateRole(
    roleId: number,
    dto: UpdateRoleDto,
    actorPermissions: Set<string>,
    origin: AuditOrigin,
  ): Promise<RoleRecord> {
    const role = await this.store.findRoleById(roleId);
    if (!role) throw new NotFoundException(`Role ${roleId} not found`);
    if (role.isSystemManaged) {
      throw new ForbiddenException('System-managed roles cannot be modified');
    }

    const name = dto.name !== undefined ? dto.name.trim() : role.name;
    const description = dto.description !== undefined ? dto.description.trim() : role.description;

    if (dto.permissionKeys !== undefined) {
      // Grants of unavailable plugin keys are invisible to the editor, so a full-set update must keep them.
      const hidden = await this.getUnavailablePermissionKeys();
      const keptHidden = this.permissionKeysOf(role).filter((key) => hidden.has(key));
      const targetKeys = [
        ...(await this.resolvePermissionKeys(dto.permissionKeys.filter((key) => !keptHidden.includes(key)))),
        ...keptHidden,
      ];
      const currentKeys = new Set(this.permissionKeysOf(role));
      const added = targetKeys.filter((k) => !currentKeys.has(k));
      const removed = [...currentKeys].filter((k) => !targetKeys.includes(k));
      this.assertActorHolds(actorPermissions, added, 'grant');
      this.assertActorHolds(actorPermissions, removed, 'revoke');

      await this.uow.run(async (scope) => {
        const adminsBefore =
          removed.length > 0 ? await this.store.countAdministratorEquivalentUsers(undefined, scope) : 0;
        await this.store.updateRoleDetails(role.id, { name, description }, scope);
        if (removed.length > 0) {
          await this.store.removeRolePermissions(role.id, removed, scope);
        }
        await this.store.addRolePermissions(role.id, added, scope);
        // same lockout guard as deleteRole: a permission removal must not drop the
        // administrator-equivalent user count from >0 to 0 (rolls back via the thrown exception)
        if (adminsBefore > 0 && (await this.store.countAdministratorEquivalentUsers(undefined, scope)) === 0) {
          throw new ForbiddenException(
            'Updating this role would leave no active user with full administrative permissions',
          );
        }
      });
      // a role's permission set changed — every user holding it is affected
      this.permissionsCache.clear();
      await this.permissionsChanged();
    } else {
      await this.store.updateRoleDetails(role.id, { name, description });
    }

    const updated = (await this.store.findRoleById(roleId)) as RoleRecord;
    await this.audit.record(roleAuditEvent('role_updated', updated, origin));
    return this.withoutUnavailable(updated, await this.getUnavailablePermissionKeys());
  }

  async deleteRole(
    roleId: number,
    actorPermissions: Set<string>,
    origin: AuditOrigin,
    reassignToRoleId?: number,
  ): Promise<void> {
    const role = await this.store.findRoleById(roleId);
    if (!role) throw new NotFoundException(`Role ${roleId} not found`);
    if (role.isSystemManaged) {
      throw new ForbiddenException('System-managed roles cannot be deleted');
    }

    // deleting a role revokes its permissions from every assigned user — same rule as updateRole/revokeRole
    this.assertActorHolds(actorPermissions, this.permissionKeysOf(role), 'revoke');

    let reassignTo: RoleRecord | null = null;
    if (reassignToRoleId !== undefined) {
      if (reassignToRoleId === roleId) {
        throw new BadRequestException('Cannot reassign users to the role being deleted');
      }
      reassignTo = await this.store.findRoleById(reassignToRoleId);
      if (!reassignTo) throw new NotFoundException(`Role ${reassignToRoleId} not found`);
      this.assertActorHolds(actorPermissions, this.permissionKeysOf(reassignTo), 'grant');
    }

    // ponytail: conservative — ignores that a reassignment target could restore administrator-equivalence.
    // Delete blocks only if it would reduce the administrator-equivalent user count from >0 to 0.
    const adminsWithoutRole = await this.store.countAdministratorEquivalentUsers(roleId);
    if (adminsWithoutRole === 0 && (await this.store.countAdministratorEquivalentUsers()) > 0) {
      throw new ForbiddenException(
        'Deleting this role would leave no active user with full administrative permissions',
      );
    }

    await this.uow.run(async (scope) => {
      if (reassignTo) {
        await this.store.reassignRoleHolders(roleId, reassignTo.id, scope);
      }
      // FK cascades remove role_permission and user_role rows
      await this.store.deleteRole(roleId, scope);
    });
    this.permissionsCache.clear();
    await this.permissionsChanged();
    await this.audit.record(roleAuditEvent('role_deleted', role, origin));
  }

  protected assertActorHolds(actorPermissions: Set<string>, keys: string[], action: 'grant' | 'revoke'): void {
    const missing = keys.filter((k) => !actorPermissions.has(k));
    if (missing.length > 0) {
      throw new ForbiddenException(`You cannot ${action} permissions you do not have: ${missing.join(', ')}`);
    }
  }
}
