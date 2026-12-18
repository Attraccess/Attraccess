import { BadRequestException, NotFoundException } from '@nestjs/common';
import type { WagoEnrollment } from './enrollment.entity';
import { controller, createWagoServiceFixture } from '../wago-service.test-fixture';
import { sessionRow } from '../rows.test-utils';
import { parseManualRevocationBody } from './removal';
import { WagoService } from './service';

describe('WagoService manual broker revocation on removal', () => {
  const services: WagoService[] = [];
  afterEach(() => {
    services.splice(0).forEach((service) => service.onModuleDestroy());
  });

  const createService = (controllers = [controller()], enrollments: WagoEnrollment[] = []) =>
    createWagoServiceFixture(services, controllers, enrollments, null);
  type Fixture = Awaited<ReturnType<typeof createService>>;

  const enrollmentRow = (overrides: Partial<WagoEnrollment> = {}): WagoEnrollment => ({
    id: 3,
    mqttServerId: 2,
    hardwareId: 'cc100-01',
    secretHash: 'secret-hash',
    identity: 'wago-enrollment-test',
    createdAt: '2026-01-01T00:00:00.000Z',
    expiresAt: '2099-01-01T00:00:00.000Z',
    revokedAt: null,
    consumedAt: null,
    ...overrides,
  });
  const manualResult = { instructions: ['Remove the user.'] };
  const claimedController = () => ({ ...controller(), trustState: 'claimed' as const, enrollmentId: null });
  const controllerUser = `wago-controller-${controller().hardwareId}`;
  /** Servers listed in `manualServers` have no automatic provider; every other server has one. */
  const provisioning = (context: Fixture['context'], manualServers: number[], revoke = jest.fn()) => {
    const availableProviders = jest.fn(async (serverId: number) =>
      manualServers.includes(serverId) ? [] : [{ providerId: 'rabbitmq' }],
    );
    (context.getMqttCredentialProvisioning as jest.Mock).mockReturnValue({ availableProviders, revoke });
    return { availableProviders, revoke };
  };

  describe('removalInfo', () => {
    it('lists the controller credential and unconsumed, unrevoked enrollments of the controller and its sessions', async () => {
      const claimed = { ...claimedController(), enrollmentId: 3 };
      const { service, context, tables } = await createService([claimed], [enrollmentRow()]);
      await tables.enrollments.insert(enrollmentRow({ id: 4, identity: 'wago-enrollment-session', secretHash: 's4' }));
      await tables.enrollments.insert(
        enrollmentRow({ id: 5, identity: 'wago-revoked', revokedAt: '2026-01-01T00:00:00.000Z', secretHash: 's5' }),
      );
      await tables.enrollments.insert(
        enrollmentRow({ id: 6, identity: 'wago-consumed', consumedAt: '2026-01-01T00:00:00.000Z', secretHash: 's6' }),
      );
      for (const enrollmentId of [4, 5, 6, 3])
        await tables.commissioningSessions.insert(sessionRow({ hardwareId: claimed.hardwareId, enrollmentId }));
      provisioning(context, [2]);

      const info = await service.removalInfo(claimed.id);

      expect(info).toEqual({
        manualRevocationRequired: true,
        credentials: [
          { mqttServerId: 2, username: controllerUser, vhost: '/' },
          { mqttServerId: 2, username: 'wago-enrollment-test', vhost: '/' },
          { mqttServerId: 2, username: 'wago-enrollment-session', vhost: '/' },
        ],
      });
      expect(JSON.stringify(info)).not.toMatch(/secret|password/i);
    });

    it('lists only the credentials on servers without an automatic provider', async () => {
      const claimed = { ...claimedController(), enrollmentId: 3 };
      const { service, context } = await createService([claimed], [enrollmentRow({ mqttServerId: 5 })]);
      const { availableProviders } = provisioning(context, [5]);
      await expect(service.removalInfo(claimed.id)).resolves.toEqual({
        manualRevocationRequired: true,
        credentials: [{ mqttServerId: 5, username: 'wago-enrollment-test', vhost: '/' }],
      });
      expect(availableProviders.mock.calls.map(([serverId]) => serverId).sort()).toEqual([2, 5]);
    });

    it('requires nothing when every server provisions automatically, or for a controller that was never claimed', async () => {
      const { service, context } = await createService([claimedController()]);
      provisioning(context, []);
      await expect(service.removalInfo(1)).resolves.toEqual({ manualRevocationRequired: false, credentials: [] });
      const fresh = await createService([{ ...controller(), enrollmentId: null }]);
      provisioning(fresh.context, [2]);
      await expect(fresh.service.removalInfo(1)).resolves.toEqual({ manualRevocationRequired: false, credentials: [] });
    });

    it('reports an unknown controller as not found', async () => {
      const { service } = await createService([]);
      await expect(service.removalInfo(99)).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  describe('assertRemovableWithoutManualRevocation', () => {
    it('answers with the manual conflict, worded like the host instructions, for every unconfirmed credential', async () => {
      const claimed = { ...claimedController(), enrollmentId: 3 };
      const { service, context } = await createService([claimed], [enrollmentRow()]);
      provisioning(context, [2]);
      await expect(service.assertRemovableWithoutManualRevocation(claimed.id)).rejects.toThrow(
        `Manual credential revocation is required: Remove or disable MQTT user "${controllerUser}" and its ACLs in vhost "/". ` +
          'Remove or disable MQTT user "wago-enrollment-test" and its ACLs in vhost "/". ' +
          'Do not grant wildcard, administrator, configure, or cross-device permissions.',
      );
      await expect(
        service.assertRemovableWithoutManualRevocation(claimed.id, {
          manuallyRevoked: [{ mqttServerId: 2, username: controllerUser }],
        }),
      ).rejects.toThrow(
        /^Manual credential revocation is required: Remove or disable MQTT user "wago-enrollment-test"/,
      );
      await expect(
        service.assertRemovableWithoutManualRevocation(claimed.id, {
          manuallyRevoked: [
            { mqttServerId: 2, username: controllerUser },
            { mqttServerId: 2, username: 'wago-enrollment-test' },
          ],
        }),
      ).resolves.toBeUndefined();
    });

    it('does not take a confirmation for one server as a confirmation for another', async () => {
      const { service, context } = await createService([claimedController()]);
      provisioning(context, [2]);
      await expect(
        service.assertRemovableWithoutManualRevocation(1, {
          manuallyRevoked: [{ mqttServerId: 7, username: controllerUser }],
        }),
      ).rejects.toThrow('Manual credential revocation is required');
    });
  });

  describe('remove', () => {
    it('refuses without the confirmation and revokes and deletes nothing', async () => {
      const { service, context, test } = await createService([claimedController()]);
      const { revoke } = provisioning(context, [2], jest.fn().mockResolvedValue(manualResult));
      await expect(service.remove(1)).rejects.toThrow('Manual credential revocation is required');
      expect(revoke).not.toHaveBeenCalled();
      expect(test.rows('controllers')).toHaveLength(1);
    });

    it('revokes nothing automatically when another credential still needs manual revocation', async () => {
      // Controller credential on an automatic broker, enrollment on a manual one: revoking the first and then stopping
      // at the second would leave a registered controller without broker access.
      const claimed = { ...claimedController(), enrollmentId: 3 };
      const { service, context, test } = await createService([claimed], [enrollmentRow({ mqttServerId: 5 })]);
      const { revoke } = provisioning(context, [5]);
      await expect(service.remove(claimed.id)).rejects.toThrow('"wago-enrollment-test"');
      expect(revoke).not.toHaveBeenCalled();
      expect(test.rows('controllers')).toHaveLength(1);
      expect(test.rows('enrollments')[0]).toMatchObject({ revokedAt: null, consumedAt: null });
    });

    it('removes with the confirmation, accepting manual results only for the confirmed credentials', async () => {
      const claimed = { ...claimedController(), enrollmentId: 3 };
      const { service, context, test } = await createService([claimed], [enrollmentRow()]);
      const { revoke } = provisioning(context, [2], jest.fn().mockResolvedValue(manualResult));
      const manuallyRevoked = [
        { mqttServerId: 2, username: controllerUser },
        { mqttServerId: 2, username: 'wago-enrollment-test' },
      ];

      await expect(service.remove(claimed.id, undefined, { manuallyRevoked })).resolves.toBe(claimed.hardwareId);

      expect(revoke).toHaveBeenCalledTimes(2);
      expect(test.rows('controllers')).toHaveLength(0);
      expect(test.rows('enrollments')[0]).toMatchObject({
        revokedAt: expect.any(String),
        consumedAt: expect.any(String),
      });
    });

    it('refuses a manual result for a credential the operator did not confirm, such as an unreachable provider', async () => {
      // The dialog listed nothing (the provider answered then); at removal time the provider is unreachable and the
      // host falls back to manual instructions. That is not what the operator confirmed.
      const { service, context, test } = await createService([claimedController()]);
      const revoke = jest.fn().mockResolvedValue(manualResult);
      (context.getMqttCredentialProvisioning as jest.Mock).mockReturnValue({
        availableProviders: jest
          .fn()
          .mockResolvedValueOnce([{ providerId: 'rabbitmq' }])
          .mockResolvedValue([]),
        revoke,
      });
      await expect(service.remove(1, undefined, { manuallyRevoked: [] })).rejects.toThrow(
        'Manual credential revocation is required: Remove the user.',
      );
      expect(revoke).toHaveBeenCalledTimes(1);
      expect(test.rows('controllers')).toHaveLength(1);
    });

    it('keeps revoking automatically when a provider exists, and does not swallow its failure', async () => {
      const { service, context, test } = await createService([claimedController()]);
      const { revoke } = provisioning(context, [], jest.fn().mockRejectedValue(new Error('broker unavailable')));
      const manuallyRevoked = [{ mqttServerId: 2, username: controllerUser }];
      await expect(service.remove(1, undefined, { manuallyRevoked })).rejects.toThrow('broker unavailable');
      expect(revoke).toHaveBeenCalledWith(expect.objectContaining({ mqttServerId: 2, username: controllerUser }));
      expect(test.rows('controllers')).toHaveLength(1);
      revoke.mockResolvedValue(undefined);
      await service.remove(1, undefined, { manuallyRevoked });
      expect(test.rows('controllers')).toHaveLength(0);
    });
  });

  describe('other callers keep the manual conflict', () => {
    it('does not accept manual instructions for an enrollment without a matching confirmation', async () => {
      const enrollment = enrollmentRow();
      const { service, context, test } = await createService([], [enrollment]);
      provisioning(context, [2], jest.fn().mockResolvedValue(manualResult));
      await expect(service.revokeEnrollmentById(enrollment.id)).rejects.toThrow('Manual credential revocation');
      await expect(
        service.revokeEnrollmentById(enrollment.id, undefined, {
          manuallyRevoked: [{ mqttServerId: 2, username: 'another-user' }],
        }),
      ).rejects.toThrow('Manual credential revocation');
      expect(test.rows('enrollments')[0]).toMatchObject({ revokedAt: null, consumedAt: null });
      await service.revokeEnrollmentById(enrollment.id, undefined, {
        manuallyRevoked: [{ mqttServerId: 2, username: enrollment.identity }],
      });
      expect(test.rows('enrollments')[0]).toMatchObject({
        revokedAt: expect.any(String),
        consumedAt: expect.any(String),
      });
    });

    it('leaves an expired enrollment on a manual broker unrevoked when its expiry timer fires', async () => {
      jest.useFakeTimers();
      try {
        const enrollment = enrollmentRow({ expiresAt: '2020-01-01T00:00:00.000Z' });
        const { service, context, test } = await createService([], [enrollment]);
        const { revoke } = provisioning(context, [2], jest.fn().mockResolvedValue(manualResult));
        Reflect.get(service, 'scheduleEnrollmentExpiry').call(service, enrollment, 0);
        await jest.advanceTimersByTimeAsync(0);
        expect(revoke).toHaveBeenCalled();
        expect(test.rows('enrollments')[0]).toMatchObject({ revokedAt: null, consumedAt: null });
      } finally {
        jest.useRealTimers();
      }
    });
  });

  describe('parseManualRevocationBody', () => {
    const credentials = [{ mqttServerId: 2, username: controllerUser }];

    it('accepts the confirmation with the listed credentials and an optional boolean force', () => {
      expect(parseManualRevocationBody({ credentialsRevoked: true, credentials })).toEqual({
        force: false,
        credentials,
      });
      expect(parseManualRevocationBody({ credentialsRevoked: true, credentials: [], force: true })).toEqual({
        force: true,
        credentials: [],
      });
    });

    it.each([
      null,
      [],
      {},
      { credentialsRevoked: false, credentials },
      { credentialsRevoked: 'true', credentials },
      { credentialsRevoked: true },
      { credentialsRevoked: true, credentials: 'all' },
      { credentialsRevoked: true, credentials, force: 'yes' },
      { credentialsRevoked: true, credentials, force: null },
      { credentialsRevoked: true, credentials, extra: 1 },
      { credentialsRevoked: true, credentials: [{ mqttServerId: '2', username: controllerUser }] },
      { credentialsRevoked: true, credentials: [{ mqttServerId: 0, username: controllerUser }] },
      { credentialsRevoked: true, credentials: [{ mqttServerId: 2, username: '' }] },
      { credentialsRevoked: true, credentials: [{ mqttServerId: 2, username: controllerUser, vhost: '/' }] },
      { credentialsRevoked: true, credentials: Array.from({ length: 101 }, () => credentials[0]) },
    ])('rejects %j', (body) => {
      expect(() => parseManualRevocationBody(body)).toThrow(BadRequestException);
    });
  });
});
