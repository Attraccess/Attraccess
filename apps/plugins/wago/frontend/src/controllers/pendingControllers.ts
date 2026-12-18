import type { CommissioningSession, WagoCommissioningState, WagoController } from '../api/client';

/** A controller that is not enrolled yet, or a setup that has no controller yet. Enrolled controllers are devices. */
export type PendingEntry =
  | { key: string; kind: 'controller'; controller: WagoController; session: CommissioningSession | null }
  | { key: string; kind: 'session'; session: CommissioningSession };

export function isResumable(state: WagoCommissioningState): boolean {
  return [
    'awaiting_delivery',
    'delivering',
    'awaiting_identity_confirmation',
    'awaiting_codesys_confirmation',
    'delivery_failed',
  ].includes(state);
}

export function pendingEntries(controllers: WagoController[], sessions: CommissioningSession[]): PendingEntry[] {
  const activeSessions = sessions.filter(
    (session) =>
      session.state !== 'completed' &&
      (session.state !== 'revoked' ||
        !!session.runtimeRecoveryAvailable ||
        !!session.managedAccessAvailable ||
        !!session.dockerProvisionState ||
        !!session.managementControllerId),
  );
  const sessionsByHardware = new Map<string, CommissioningSession>();
  for (const session of sessions) {
    if (!sessionsByHardware.has(session.hardwareId)) sessionsByHardware.set(session.hardwareId, session);
  }
  const controllerHardware = new Set(controllers.map((controller) => controller.hardwareId));
  return [
    ...controllers
      .filter((controller) => controller.trustState !== 'claimed')
      .map((controller) => ({
        key: `controller-${controller.id}`,
        kind: 'controller' as const,
        controller,
        session: sessionsByHardware.get(controller.hardwareId) ?? null,
      })),
    ...activeSessions
      .filter((session) => !controllerHardware.has(session.hardwareId))
      .map((session) => ({ key: `session-${session.id}`, kind: 'session' as const, session })),
  ];
}

/** The session of a controller, the first one found for its hardware. */
export function sessionOf(controller: WagoController, sessions: CommissioningSession[]): CommissioningSession | null {
  return sessions.find((session) => session.hardwareId === controller.hardwareId) ?? null;
}
