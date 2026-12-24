import type { CommissioningSession, RuntimeUpdateStatus, WagoController } from '../api/client';
import type { CommissioningVerificationResult } from '../commissioning/status/useCommissioningVerification';

export interface ControllerStatusLabel {
  /** Translation key of the label. */
  key: string;
  color: 'success' | 'warning' | 'default';
}

export interface ControllerStatusInput {
  controller: WagoController;
  session: CommissioningSession | null;
  status?: RuntimeUpdateStatus;
  /** The runtime status could not be read. */
  unavailable: boolean;
  /** The controller announced itself, but its enrollment ran out before it was claimed. */
  enrollmentExpired: boolean;
  /** The enrollment of the setup is still being checked. */
  checkingEnrollment: boolean;
  verification: Pick<CommissioningVerificationResult, 'unavailable' | 'enrollmentComplete' | 'runtimeVerified'>;
}

const warning = (key: string): ControllerStatusLabel => ({ key, color: 'warning' });

/** A newer runtime is due, or the controller runs another image than the one it should run. */
export function runtimeUpdatePending(controller: WagoController, status?: RuntimeUpdateStatus): boolean {
  if (controller.connectivity === 'runtime_update' || status?.runtimeUpdateRequired) return true;
  const runtime = status?.runtime;
  return !!(runtime?.runningImageId && runtime.desiredImageId && runtime.runningImageId !== runtime.desiredImageId);
}

function needsAttention(controller: WagoController, status?: RuntimeUpdateStatus): boolean {
  if (controller.compatibilityError || status?.blocker || status?.update?.failure) return true;
  return status?.management === 'recovery_required' || status?.management === 'reenrol_required';
}

function setupPending({ status, checkingEnrollment, verification }: ControllerStatusInput): boolean {
  if (status?.management === 'pending' || status?.management === 'verified') return true;
  return checkingEnrollment && !(verification.enrollmentComplete && verification.runtimeVerified);
}

/** An online, enrolled controller: what still keeps it from being ready, if anything. */
function onlineStatusLabel(input: ControllerStatusInput): ControllerStatusLabel {
  if (input.unavailable || input.verification.unavailable) return warning('controllers.unavailable');
  if (needsAttention(input.controller, input.status)) return warning('controllers.attention');
  if (setupPending(input)) return warning('controllers.setupPending');
  return { key: 'connectivity.online', color: 'success' };
}

/**
 * The one status a controller shows. Enrollment comes first, then a controller that does not respond or checks
 * its software, then a software update, then any other connection state, and only for an online controller the
 * runtime status and setup.
 */
export function controllerStatusLabel(input: ControllerStatusInput): ControllerStatusLabel {
  const { controller } = input;
  if (controller.trustState !== 'claimed') {
    if (input.enrollmentExpired) return warning('controllers.attention');
    return warning(input.session ? 'controllers.enrolling' : 'connectivity.untrusted');
  }
  if (controller.connectivity === 'stale' || controller.connectivity === 'runtime_check')
    return warning(`connectivity.${controller.connectivity}`);
  if (runtimeUpdatePending(controller, input.status)) return warning('connectivity.runtime_update');
  if (controller.connectivity !== 'online') return { key: `connectivity.${controller.connectivity}`, color: 'default' };
  return onlineStatusLabel(input);
}
