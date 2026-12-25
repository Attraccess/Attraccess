import { UserRoleSource } from '@attraccess/application-models';
import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import type { AuditOrigin } from '../../audit/recorder/audit-event';
import { UserNotFoundException } from '../../exceptions/user.notFound.exception';
import { UserPermissionsChangedEvent } from './events/user-permissions-changed.event';
import {
  makePermission,
  makeRole,
  makeRoleWith,
  makeUserRole,
  registerRbacServiceFixture,
} from './rbac.service.rbac-service.test-fixture';

const origin: AuditOrigin = { actor: { id: 1, authenticationMethod: 'session' } };

describe('RbacService', () => {
  const fixture = registerRbacServiceFixture();

  it('detects the last active administrator through the store, inside the caller scope when given', async () => {
    fixture.store.isLastAdministrator.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    const scope = { isOpen: true, afterCommit: jest.fn() };

    expect(await fixture.service.isLastAdministrator(10)).toBe(true);
    expect(await fixture.service.isLastAdministrator(10, scope)).toBe(false);

    expect(fixture.store.isLastAdministrator).toHaveBeenNthCalledWith(1, 10, undefined);
    expect(fixture.store.isLastAdministrator).toHaveBeenNthCalledWith(2, 10, scope);
  });

  it('accepts an engine transaction handle from a caller that has not moved to unit-of-work scopes yet', async () => {
    const manager = { connection: {} } as never;
    fixture.store.findRoleByKey.mockResolvedValue(makeRole({ id: 5, key: 'administrator' }));
    fixture.store.addManualAssignment.mockResolvedValue(makeUserRole({ roleId: 5 }));

    await fixture.service.assignRoleByKey(10, 'administrator', manager);

    const scope = fixture.store.findRoleByKey.mock.calls[0][1];
    expect(scope).toBe(fixture.store.addManualAssignment.mock.calls[0][2]);
    expect(scope).toBeDefined();
    expect(scope).toBe(manager);
  });

  describe('assignRoleByKey', () => {
    it('assigns a role by key idempotently and invalidates only without a containing transaction', async () => {
      const role = makeRole({ id: 3, key: 'member' });
      fixture.store.findRoleByKey.mockResolvedValue(role);
      fixture.store.addManualAssignment.mockResolvedValue(makeUserRole({ roleId: 3 }));

      await fixture.service.assignRoleByKey(10, 'member');
      expect(fixture.store.addManualAssignment).toHaveBeenCalledWith(10, 3, undefined);
      expect(fixture.eventEmitter.emit).toHaveBeenCalledWith(
        UserPermissionsChangedEvent.EVENT_NAME,
        expect.objectContaining({ userId: 10 }),
      );

      const existing = makeUserRole({ id: 9, roleId: 3 });
      fixture.store.findManualAssignment.mockResolvedValue(existing);
      expect(await fixture.service.assignRoleByKey(10, 'member')).toBe(existing);
      expect(fixture.store.addManualAssignment).toHaveBeenCalledTimes(1);
    });

    it('returns null for an unknown role key', async () => {
      expect(await fixture.service.assignRoleByKey(10, 'nope')).toBeNull();
    });

    it('does not invalidate before a caller-owned transaction commits', async () => {
      fixture.store.findRoleByKey.mockResolvedValue(makeRole({ id: 3 }));
      fixture.store.addManualAssignment.mockResolvedValue(makeUserRole());

      await fixture.service.assignRoleByKey(10, 'member', { isOpen: true, afterCommit: jest.fn() });

      expect(fixture.eventEmitter.emit).not.toHaveBeenCalled();
    });
  });

  it('looks up a single role key', async () => {
    fixture.store.roleKeyOf.mockResolvedValueOnce('member').mockResolvedValueOnce(null);

    expect(await fixture.service.getRoleKey(4)).toBe('member');
    expect(await fixture.service.getRoleKey(5)).toBeNull();
  });

  describe('getEffectivePermissions', () => {
    it('returns empty set when user has no roles', async () => {
      expect((await fixture.service.getEffectivePermissions(1)).size).toBe(0);
    });

    it('returns the permissions of all assigned roles and caches them until bypassed', async () => {
      fixture.store.permissionKeysOf.mockResolvedValue(['a.read', 'b.write']);

      expect([...(await fixture.service.getEffectivePermissions(1))].sort()).toEqual(['a.read', 'b.write']);
      await fixture.service.getEffectivePermissions(1);
      expect(fixture.store.permissionKeysOf).toHaveBeenCalledTimes(1);

      await fixture.service.getEffectivePermissions(1, true);
      expect(fixture.store.permissionKeysOf).toHaveBeenCalledTimes(2);
    });
  });

  it('lists the users holding a permission through the store', async () => {
    fixture.store.userIdsWithPermission.mockResolvedValue([3, 4]);

    expect(await fixture.service.getUserIdsWithPermission('x.y')).toEqual([3, 4]);
    expect(fixture.store.userIdsWithPermission).toHaveBeenCalledWith('x.y');
  });

  it('finds fixers: active holders of the permission, else active administrators', async () => {
    fixture.store.activeUserIdsWithPermission.mockResolvedValueOnce([5]);
    expect(await fixture.service.getActiveFixerIds('system.sso.manage')).toEqual([5]);
    expect(fixture.store.activeUserIdsWithRole).not.toHaveBeenCalled();

    fixture.store.activeUserIdsWithPermission.mockResolvedValueOnce([]);
    fixture.store.activeUserIdsWithRole.mockResolvedValueOnce([1, 2]);
    expect(await fixture.service.getActiveFixerIds('system.sso.manage')).toEqual([1, 2]);
    expect(fixture.store.activeUserIdsWithRole).toHaveBeenCalledWith('administrator');
  });

  describe('assignRole', () => {
    it('throws UserNotFoundException when user does not exist', async () => {
      fixture.store.userExists.mockResolvedValue(false);
      await expect(fixture.service.assignRole(99, 1, new Set())).rejects.toBeInstanceOf(UserNotFoundException);
    });

    it('throws NotFoundException when role does not exist', async () => {
      await expect(fixture.service.assignRole(10, 99, new Set())).rejects.toBeInstanceOf(NotFoundException);
    });

    it('throws ForbiddenException when actor lacks a permission the role grants', async () => {
      fixture.store.findRoleById.mockResolvedValue(makeRoleWith(['a.read', 'b.write']));

      await expect(fixture.service.assignRole(10, 1, new Set(['a.read']))).rejects.toBeInstanceOf(ForbiddenException);
      expect(fixture.store.addManualAssignment).not.toHaveBeenCalled();
    });

    it('returns the existing assignment without a second write', async () => {
      fixture.store.findRoleById.mockResolvedValue(makeRoleWith(['a.read']));
      const existing = makeUserRole();
      fixture.store.findManualAssignment.mockResolvedValue(existing);

      expect(await fixture.service.assignRole(10, 1, new Set(['a.read']))).toBe(existing);
      expect(fixture.store.addManualAssignment).not.toHaveBeenCalled();
    });

    it('creates a new assignment when the actor holds every permission, and succeeds for an empty role', async () => {
      const created = makeUserRole({ id: 2 });
      fixture.store.findRoleById.mockResolvedValue(makeRoleWith(['a.read']));
      fixture.store.addManualAssignment.mockResolvedValue(created);

      expect(await fixture.service.assignRole(10, 1, new Set(['a.read']))).toBe(created);
      expect(fixture.eventEmitter.emit).toHaveBeenCalledTimes(1);

      fixture.store.findRoleById.mockResolvedValue(makeRole());
      expect(await fixture.service.assignRole(10, 1, new Set())).toBe(created);
    });
  });

  describe('revokeRole', () => {
    it('throws UserNotFoundException when user does not exist', async () => {
      fixture.store.userExists.mockResolvedValue(false);
      await expect(fixture.service.revokeRole(99, 1, new Set())).rejects.toBeInstanceOf(UserNotFoundException);
    });

    it('throws NotFoundException when role does not exist', async () => {
      await expect(fixture.service.revokeRole(10, 99, new Set())).rejects.toBeInstanceOf(NotFoundException);
    });

    it('throws ForbiddenException when actor lacks a permission the role grants', async () => {
      fixture.store.findRoleById.mockResolvedValue(makeRoleWith(['a.read']));
      await expect(fixture.service.revokeRole(10, 1, new Set())).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('refuses to remove the last enabled administrator and checks it in the same unit of work as the delete', async () => {
      fixture.store.findRoleById.mockResolvedValue(makeRole({ id: 2, key: 'administrator' }));
      fixture.store.isLastAdministrator.mockResolvedValue(true);

      await expect(fixture.service.revokeRole(10, 2, new Set())).rejects.toBeInstanceOf(ForbiddenException);

      expect(fixture.store.isLastAdministrator).toHaveBeenCalledWith(10, fixture.uow.scopes[0]);
      expect(fixture.store.revokeManualAssignment).not.toHaveBeenCalled();
    });

    it('lets the last enabled administrator lose the manual assignment while SSO still grants the role', async () => {
      fixture.store.findRoleById.mockResolvedValue(makeRole({ id: 2, key: 'administrator' }));
      fixture.store.isLastAdministrator.mockResolvedValue(true);
      fixture.store.findUserRoles.mockResolvedValue([
        { roleId: 2, source: UserRoleSource.MANUAL },
        { roleId: 2, source: UserRoleSource.SSO },
      ] as never);

      await fixture.service.revokeRole(10, 2, new Set());

      expect(fixture.store.revokeManualAssignment).toHaveBeenCalledWith(10, 2, fixture.uow.scopes[0]);
    });

    it('still refuses the last enabled administrator whose SSO assignments grant other roles only', async () => {
      fixture.store.findRoleById.mockResolvedValue(makeRole({ id: 2, key: 'administrator' }));
      fixture.store.isLastAdministrator.mockResolvedValue(true);
      fixture.store.findUserRoles.mockResolvedValue([
        { roleId: 2, source: UserRoleSource.MANUAL },
        { roleId: 3, source: UserRoleSource.SSO },
      ] as never);

      await expect(fixture.service.revokeRole(10, 2, new Set())).rejects.toBeInstanceOf(ForbiddenException);
      expect(fixture.store.revokeManualAssignment).not.toHaveBeenCalled();
    });

    it('allows revoking the administrator role when another enabled administrator exists', async () => {
      fixture.store.findRoleById.mockResolvedValue(makeRole({ id: 2, key: 'administrator' }));
      fixture.store.isLastAdministrator.mockResolvedValue(false);

      await fixture.service.revokeRole(10, 2, new Set());

      expect(fixture.store.revokeManualAssignment).toHaveBeenCalledWith(10, 2, fixture.uow.scopes[0]);
      expect(fixture.eventEmitter.emit).toHaveBeenCalledTimes(1);
    });

    it('throws ConflictException when the role is not manually assigned to the user', async () => {
      fixture.store.findRoleById.mockResolvedValue(makeRole());
      fixture.store.revokeManualAssignment.mockResolvedValue(false);

      await expect(fixture.service.revokeRole(10, 1, new Set())).rejects.toBeInstanceOf(ConflictException);
      expect(fixture.eventEmitter.emit).not.toHaveBeenCalled();
    });

    it('revokes a manual assignment when the actor holds every permission', async () => {
      fixture.store.findRoleById.mockResolvedValue(makeRoleWith(['a.read']));

      await fixture.service.revokeRole(10, 1, new Set(['a.read']));

      expect(fixture.store.revokeManualAssignment).toHaveBeenCalledWith(10, 1);
      expect(fixture.eventEmitter.emit).toHaveBeenCalledTimes(1);
    });
  });

  describe('syncSsoRoles', () => {
    it('runs the reconciliation in one unit of work and invalidates only when something changed', async () => {
      fixture.store.syncSsoAssignments.mockResolvedValueOnce({ added: ['member'], removed: [], updated: [] });
      fixture.store.syncSsoAssignments.mockResolvedValueOnce({ added: [], removed: [], updated: [] });

      expect(await fixture.service.syncSsoRoles(10, [{ roleKey: 'member' }], 'oidc', 3)).toEqual({
        added: ['member'],
        removed: [],
        updated: [],
      });
      expect(fixture.store.syncSsoAssignments).toHaveBeenCalledWith(
        10,
        [{ roleKey: 'member' }],
        'oidc',
        3,
        fixture.uow.scopes[0],
      );
      expect(fixture.eventEmitter.emit).toHaveBeenCalledTimes(1);

      await fixture.service.syncSsoRoles(10, [], 'oidc', 3);
      expect(fixture.eventEmitter.emit).toHaveBeenCalledTimes(1);
    });

    it('does not invalidate when the reconciliation fails', async () => {
      fixture.store.syncSsoAssignments.mockRejectedValueOnce(new Error('write failed'));

      await expect(fixture.service.syncSsoRoles(10, [], 'oidc', 3)).rejects.toThrow('write failed');
      expect(fixture.eventEmitter.emit).not.toHaveBeenCalled();
    });
  });

  describe('assignDefaultRoles', () => {
    it('assigns all default roles that are not yet assigned', async () => {
      fixture.store.findDefaultRoles.mockResolvedValue([makeRole({ id: 1 }), makeRole({ id: 2 })]);
      fixture.store.findManualAssignment.mockResolvedValueOnce(null).mockResolvedValueOnce(makeUserRole());

      await fixture.service.assignDefaultRoles(10);

      expect(fixture.store.addManualAssignment).toHaveBeenCalledTimes(1);
      expect(fixture.store.addManualAssignment).toHaveBeenCalledWith(10, 1, undefined);
      expect(fixture.eventEmitter.emit).toHaveBeenCalledTimes(1);
    });

    it('does nothing when there are no default roles', async () => {
      await fixture.service.assignDefaultRoles(10);
      expect(fixture.store.addManualAssignment).not.toHaveBeenCalled();
    });

    it('does not invalidate before a caller-owned transaction commits', async () => {
      fixture.store.findDefaultRoles.mockResolvedValue([makeRole({ id: 1 })]);

      await fixture.service.assignDefaultRoles(10, { isOpen: true, afterCommit: jest.fn() });

      expect(fixture.eventEmitter.emit).not.toHaveBeenCalled();
    });
  });

  it('lists roles with their user counts and permissions', async () => {
    const roles = [{ ...makeRole(), userCount: 3 }];
    fixture.store.listRolesWithUserCounts.mockResolvedValue(roles);

    expect(await fixture.service.getRolesWithUsage()).toEqual(roles);
    fixture.store.listPermissions.mockResolvedValue([makePermission('a.read')]);
    expect((await fixture.service.getPermissions()).map((p) => p.key)).toEqual(['a.read']);
  });

  it('hides grants of unavailable plugin keys from role lists unless a ceiling check asks for them', async () => {
    const role = makeRoleWith(['users.read', 'acme.widgets.read']);
    fixture.store.listRoles.mockResolvedValue([role]);
    fixture.store.listRolesWithUserCounts.mockResolvedValue([{ ...role, userCount: 1 }]);
    fixture.store.listUnavailablePermissionKeys.mockResolvedValue(['acme.widgets.read']);

    const keys = (roles: Array<{ rolePermissions?: Array<{ permissionKey: string }> }>) =>
      roles.map((r) => r.rolePermissions?.map((rp) => rp.permissionKey));
    expect(keys(await fixture.service.getRoles())).toEqual([['users.read']]);
    expect(keys(await fixture.service.getRolesWithUsage())).toEqual([['users.read']]);
    expect(keys(await fixture.service.getRoles(true))).toEqual([['users.read', 'acme.widgets.read']]);
    // the stored record is not changed by the filtering
    expect(role.rolePermissions).toHaveLength(2);
  });

  it('adds dormant role grants to the grant ceiling, for tokens only inside their own scope', async () => {
    fixture.store.dormantPermissionKeysOf.mockResolvedValue(['acme.widgets.read', 'acme.widgets.manage']);
    const effectivePermissions = new Set(['users.read']);

    const session = await fixture.service.getGrantCeiling({ id: 10, effectivePermissions });
    const token = await fixture.service.getGrantCeiling({
      id: 10,
      effectivePermissions,
      authenticationMethod: 'api-token',
      permissionScope: ['acme.widgets.read'],
    });

    expect([...session].sort()).toEqual(['acme.widgets.manage', 'acme.widgets.read', 'users.read']);
    expect([...token].sort()).toEqual(['acme.widgets.read', 'users.read']);
    expect(fixture.store.dormantPermissionKeysOf).toHaveBeenCalledWith(10, undefined);
  });

  describe('createRole', () => {
    it('creates a custom role with a slugified key and permissions', async () => {
      fixture.store.findKnownPermissionKeys.mockResolvedValue(['a.read']);
      fixture.store.createRole.mockResolvedValue(makeRoleWith(['a.read'], { id: 42, key: 'lab-tech' }));

      const created = await fixture.service.createRole(
        { name: ' Lab Tech! ', description: ' d ', permissionKeys: ['a.read'] },
        new Set(['a.read']),
        origin,
      );

      expect(fixture.store.createRole).toHaveBeenCalledWith({ key: 'lab-tech', name: 'Lab Tech!', description: 'd' }, [
        'a.read',
      ]);
      expect(created.id).toBe(42);
      expect(fixture.audit.record).toHaveBeenCalledWith(expect.objectContaining({ domain: 'identity' }));
    });

    it('appends a numeric suffix when the key is already taken', async () => {
      fixture.store.roleKeyTaken.mockResolvedValueOnce(true).mockResolvedValueOnce(true).mockResolvedValue(false);
      fixture.store.createRole.mockResolvedValue(makeRole({ key: 'lab-3' }));

      await fixture.service.createRole({ name: 'Lab', permissionKeys: [] }, new Set(), origin);

      expect(fixture.store.createRole.mock.calls[0][0]).toMatchObject({ key: 'lab-3', description: '' });
    });

    it('rejects unknown permission keys', async () => {
      fixture.store.findKnownPermissionKeys.mockResolvedValue(['a.read']);

      await expect(
        fixture.service.createRole({ name: 'X', permissionKeys: ['a.read', 'zz'] }, new Set(['a.read']), origin),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(fixture.store.createRole).not.toHaveBeenCalled();
    });

    it('rejects granting permissions the actor does not have', async () => {
      fixture.store.findKnownPermissionKeys.mockResolvedValue(['a.read']);

      await expect(
        fixture.service.createRole({ name: 'X', permissionKeys: ['a.read'] }, new Set(), origin),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect(fixture.store.createRole).not.toHaveBeenCalled();
    });
  });

  describe('updateRole', () => {
    it('throws NotFoundException for a missing role', async () => {
      await expect(fixture.service.updateRole(9, {}, new Set(), origin)).rejects.toBeInstanceOf(NotFoundException);
    });

    it('rejects modification of system-managed roles', async () => {
      fixture.store.findRoleById.mockResolvedValue(makeRole({ isSystemManaged: true }));
      await expect(fixture.service.updateRole(1, { name: 'x' }, new Set(), origin)).rejects.toBeInstanceOf(
        ForbiddenException,
      );
    });

    it('updates name and description without touching permissions', async () => {
      fixture.store.findRoleById.mockResolvedValue(makeRole({ name: 'Old', description: 'Old' }));

      await fixture.service.updateRole(1, { name: ' New ' }, new Set(), origin);

      expect(fixture.store.updateRoleDetails).toHaveBeenCalledWith(1, { name: 'New', description: 'Old' });
      expect(fixture.store.addRolePermissions).not.toHaveBeenCalled();
      expect(fixture.eventEmitter.emit).not.toHaveBeenCalled();
    });

    it('rejects adding or removing permissions the actor does not have', async () => {
      fixture.store.findRoleById.mockResolvedValue(makeRoleWith(['a.read']));
      fixture.store.findKnownPermissionKeys.mockImplementation(async (keys: string[]) => keys);

      await expect(
        fixture.service.updateRole(1, { permissionKeys: ['a.read', 'b.write'] }, new Set(['a.read']), origin),
      ).rejects.toBeInstanceOf(ForbiddenException);
      await expect(fixture.service.updateRole(1, { permissionKeys: [] }, new Set(), origin)).rejects.toBeInstanceOf(
        ForbiddenException,
      );
      expect(fixture.store.updateRoleDetails).not.toHaveBeenCalled();
    });

    it('blocks a permission removal that would leave no administrator-equivalent user', async () => {
      fixture.store.findRoleById.mockResolvedValue(makeRoleWith(['a.read']));
      fixture.store.findKnownPermissionKeys.mockResolvedValue([]);
      fixture.store.countAdministratorEquivalentUsers.mockResolvedValueOnce(1).mockResolvedValueOnce(0);

      await expect(
        fixture.service.updateRole(1, { permissionKeys: [] }, new Set(['a.read']), origin),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect(fixture.eventEmitter.emit).not.toHaveBeenCalled();
    });

    it('applies permission set changes in one unit of work and invalidates every cache entry', async () => {
      fixture.store.findRoleById
        .mockResolvedValueOnce(makeRoleWith(['a.read', 'b.write']))
        .mockResolvedValueOnce(makeRoleWith(['b.write', 'c.run']));
      fixture.store.findKnownPermissionKeys.mockImplementation(async (keys: string[]) => keys);
      fixture.store.countAdministratorEquivalentUsers.mockResolvedValue(1);

      await fixture.service.updateRole(
        1,
        { permissionKeys: ['b.write', 'c.run'] },
        new Set(['a.read', 'c.run']),
        origin,
      );

      const [scope] = fixture.uow.scopes;
      expect(fixture.uow.scopes).toHaveLength(1);
      expect(fixture.store.removeRolePermissions).toHaveBeenCalledWith(1, ['a.read'], scope);
      expect(fixture.store.addRolePermissions).toHaveBeenCalledWith(1, ['c.run'], scope);
      expect(fixture.eventEmitter.emit).toHaveBeenCalledWith(
        UserPermissionsChangedEvent.EVENT_NAME,
        expect.objectContaining({ userId: undefined }),
      );
    });
  });

  describe('deleteRole', () => {
    it('throws NotFoundException for a missing role', async () => {
      await expect(fixture.service.deleteRole(9, new Set(), origin)).rejects.toBeInstanceOf(NotFoundException);
    });

    it('rejects deletion of system-managed roles', async () => {
      fixture.store.findRoleById.mockResolvedValue(makeRole({ isSystemManaged: true }));
      await expect(fixture.service.deleteRole(1, new Set(), origin)).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('rejects deleting a role whose permissions exceed the actor', async () => {
      fixture.store.findRoleById.mockResolvedValue(makeRoleWith(['a.read']));
      await expect(fixture.service.deleteRole(1, new Set(), origin)).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('rejects reassigning to the role being deleted, to a missing role and to a role beyond the actor', async () => {
      fixture.store.findRoleById.mockResolvedValueOnce(makeRole({ id: 1 }));
      await expect(fixture.service.deleteRole(1, new Set(), origin, 1)).rejects.toBeInstanceOf(BadRequestException);

      fixture.store.findRoleById.mockResolvedValueOnce(makeRole({ id: 1 })).mockResolvedValueOnce(null);
      await expect(fixture.service.deleteRole(1, new Set(), origin, 2)).rejects.toBeInstanceOf(NotFoundException);

      fixture.store.findRoleById
        .mockResolvedValueOnce(makeRole({ id: 1 }))
        .mockResolvedValueOnce(makeRoleWith(['x.y'], { id: 2 }));
      await expect(fixture.service.deleteRole(1, new Set(), origin, 2)).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('blocks deletion that would leave no administrator-equivalent user', async () => {
      fixture.store.findRoleById.mockResolvedValue(makeRole({ id: 4 }));
      fixture.store.countAdministratorEquivalentUsers.mockResolvedValueOnce(0).mockResolvedValueOnce(2);

      await expect(fixture.service.deleteRole(4, new Set(), origin)).rejects.toBeInstanceOf(ForbiddenException);
      expect(fixture.store.deleteRole).not.toHaveBeenCalled();
    });

    it('deletes a custom role when administrator-equivalence is preserved', async () => {
      fixture.store.findRoleById.mockResolvedValue(makeRole({ id: 4 }));
      fixture.store.countAdministratorEquivalentUsers.mockResolvedValue(1);

      await fixture.service.deleteRole(4, new Set(), origin);

      expect(fixture.store.deleteRole).toHaveBeenCalledWith(4, fixture.uow.scopes[0]);
      expect(fixture.store.reassignRoleHolders).not.toHaveBeenCalled();
      expect(fixture.audit.record).toHaveBeenCalledWith(expect.objectContaining({ domain: 'identity' }));
    });

    it('reassigns affected users to the target role before deleting, in the same unit of work', async () => {
      fixture.store.findRoleById
        .mockResolvedValueOnce(makeRole({ id: 4 }))
        .mockResolvedValueOnce(makeRole({ id: 5, key: 'other' }));
      fixture.store.countAdministratorEquivalentUsers.mockResolvedValue(1);

      await fixture.service.deleteRole(4, new Set(), origin, 5);

      const [scope] = fixture.uow.scopes;
      expect(fixture.store.reassignRoleHolders).toHaveBeenCalledWith(4, 5, scope);
      expect(fixture.store.deleteRole).toHaveBeenCalledWith(4, scope);
      expect(fixture.store.reassignRoleHolders.mock.invocationCallOrder[0]).toBeLessThan(
        fixture.store.deleteRole.mock.invocationCallOrder[0],
      );
    });
  });

  describe('assertMayControlAccount', () => {
    const actor = (id: number, ...keys: string[]) => ({
      id,
      effectivePermissions: new Set(keys),
      authenticationMethod: 'session',
    });
    const holdings = (active: Record<number, string[]>, dormant: Record<number, string[]> = {}) => {
      fixture.store.permissionKeysOf.mockImplementation(async (id: number) => active[id] ?? []);
      fixture.store.dormantPermissionKeysOf.mockImplementation(async (id: number) => dormant[id] ?? []);
    };

    it.each([
      ['fewer', ['users.update']],
      ['the same', ['users.update', 'users.read']],
      ['no', []],
    ])('allows an account with %s permissions', async (_name, target) => {
      holdings({ 7: target });
      await expect(
        fixture.service.assertMayControlAccount(actor(1, 'users.update', 'users.read'), 7),
      ).resolves.toBeUndefined();
    });

    it('refuses an account with any permission the actor lacks, without naming it', async () => {
      holdings({ 7: ['users.update', 'system.settings.manage'] });
      const error = await fixture.service
        .assertMayControlAccount(actor(1, 'users.update', 'users.read'), 7)
        .catch((e: unknown) => e);
      expect(error).toBeInstanceOf(ForbiddenException);
      expect(JSON.stringify((error as ForbiddenException).getResponse())).toContain('UserPermissionsExceedYourOwn');
      expect(JSON.stringify((error as ForbiddenException).getResponse())).not.toContain('system.settings.manage');
    });

    it('counts permissions of plugins that are not loaded, on both sides', async () => {
      holdings({ 7: [] }, { 7: ['acme.widgets.manage'] });
      await expect(fixture.service.assertMayControlAccount(actor(1, 'users.update'), 7)).rejects.toThrow(
        'UserPermissionsExceedYourOwn',
      );
      holdings({ 7: [] }, { 7: ['acme.widgets.manage'], 1: ['acme.widgets.manage'] });
      await expect(fixture.service.assertMayControlAccount(actor(1, 'users.update'), 7)).resolves.toBeUndefined();
    });

    it('measures a token by its own scope, not by the permissions of its owner', async () => {
      holdings({ 1: ['users.update', 'resources.read'], 7: ['resources.read'] }, { 1: ['acme.widgets.manage'] });
      const token = {
        ...actor(1, 'users.update'),
        authenticationMethod: 'api-token',
        permissionScope: ['users.update'],
      };
      await expect(fixture.service.assertMayControlAccount(token, 7)).rejects.toThrow('UserPermissionsExceedYourOwn');
    });

    it('does not trust a cached permission set of the target', async () => {
      holdings({ 7: [] });
      await fixture.service.getEffectivePermissions(7);
      holdings({ 7: ['system.settings.manage'] });
      await expect(fixture.service.assertMayControlAccount(actor(1, 'users.update'), 7)).rejects.toThrow(
        'UserPermissionsExceedYourOwn',
      );
    });

    it('lets only a signed-in session act on its own account', async () => {
      await expect(fixture.service.assertMayControlAccount(actor(1), 1)).resolves.toBeUndefined();
      for (const authenticationMethod of ['api-token', 'mcp-oauth', undefined]) {
        await expect(
          fixture.service.assertMayControlAccount({ ...actor(1, 'users.update'), authenticationMethod }, 1),
        ).rejects.toThrow('UserPermissionsExceedYourOwn');
      }
    });
  });
});
