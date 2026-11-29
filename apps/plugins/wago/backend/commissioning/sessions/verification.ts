import type { PluginContext } from '@attraccess/plugins-backend-sdk';
import type { WagoCommissioningSession } from './session.entity';
import { openWagoStorage } from '../../storage';
import type { CommissioningRuntimeState } from '../readiness/readiness';
import { STALE_AFTER_MS, staleAfterMs } from '../../controllers/presence';

export async function commissioningVerification(
  context: Pick<PluginContext, 'storage'>,
  session: WagoCommissioningSession,
  runtime?: CommissioningRuntimeState,
) {
  const tables = openWagoStorage(context);
  const controller = await tables.controllers.findOne({
    where: { hardwareId: session.hardwareId, mqttServerId: session.mqttServerId },
  });
  const enrollment = session.enrollmentId === null ? null : await tables.enrollments.get(session.enrollmentId);
  const revision = controller
    ? await tables.configurationRevisions.findOne({
        where: { controllerId: controller.id },
        orderBy: [{ field: 'revision', direction: 'desc' }],
      })
    : null;
  const heartbeat = controller?.lastHeartbeatAt ? Date.parse(controller.lastHeartbeatAt) : NaN;
  // The runtime state is republished with every heartbeat, so the controller's own stale rule applies to it. The stored
  // heartbeat is a checkpoint written about every 30 s, so it keeps the 90 s rule.
  const staleAfter = staleAfterMs(controller?.capabilities);
  const permanentConnection = Boolean(
    controller?.trustState === 'claimed' &&
    controller.enrollmentId === session.enrollmentId &&
    heartbeat >= Date.parse(session.createdAt) &&
    heartbeat <= Date.now() &&
    Date.now() - heartbeat < STALE_AFTER_MS &&
    !controller.compatibilityError,
  );
  const runtimeFresh = Boolean(
    runtime &&
    runtime.timestamp >= Date.parse(session.createdAt) &&
    Date.now() - runtime.timestamp < staleAfter &&
    runtime.timestamp <= Date.now(),
  );
  const hardwareReadiness = !runtime
    ? 'unverified'
    : !runtimeFresh
      ? 'stale'
      : runtime.connected &&
          runtime.ready &&
          runtime.hardwareAvailable &&
          runtime.configurationAccepted &&
          revision?.state === 'applied' &&
          runtime.revision === revision.revision &&
          runtime.contentHash === revision.contentHash
        ? 'ready'
        : 'not_ready';
  return {
    controllerId:
      controller?.trustState === 'claimed' && controller.enrollmentId === session.enrollmentId ? controller.id : null,
    permanentConnection,
    enrollmentRevoked: Boolean(
      enrollment?.revokedAt &&
      enrollment.hardwareId === session.hardwareId &&
      enrollment.mqttServerId === session.mqttServerId,
    ),
    configurationApplied: Boolean(
      revision?.state === 'applied' &&
      revision.reportedAt &&
      Date.parse(revision.reportedAt) >= Date.parse(session.createdAt),
    ),
    // No qualified firmware-31 management transition or hardware health evidence exists yet.
    // Never turn a successful claim publication into a hardened-device success signal.
    managementHardening: 'unverified' as const,
    hardwareReadiness,
    physicalQualification: 'required' as const,
    ready: false as const,
  };
}
