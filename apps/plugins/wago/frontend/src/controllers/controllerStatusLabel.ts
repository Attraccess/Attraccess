import type { RuntimeUpdateStatus, WagoController } from '../api/client';

export interface ControllerStatusLabel {
  /** Translation key of the label. */
  key: string;
  color: 'success' | 'warning' | 'default';
}

export interface ControllerStatusInput {
  controller: WagoController;
  status?: RuntimeUpdateStatus;
  /** The runtime status could not be read. */
  unavailable: boolean;
  /** A setup of this controller has not finished. */
  setupUnfinished: boolean;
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

function setupPending({ status, setupUnfinished }: ControllerStatusInput): boolean {
  return setupUnfinished || status?.management === 'pending' || status?.management === 'verified';
}

/** An online, enrolled controller: what still keeps it from being ready, if anything. */
function onlineStatusLabel(input: ControllerStatusInput): ControllerStatusLabel {
  if (input.unavailable) return warning('controllers.unavailable');
  if (needsAttention(input.controller, input.status)) return warning('controllers.attention');
  if (setupPending(input)) return warning('controllers.setupPending');
  return { key: 'connectivity.online', color: 'success' };
}

/**
 * The one status a controller shows. Registration comes first, then a controller that does not respond or checks
 * its software, then a software update, then any other connection state, and only for an online controller the
 * runtime status and setup.
 */
export function controllerStatusLabel(input: ControllerStatusInput): ControllerStatusLabel {
  const { controller } = input;
  if (controller.trustState !== 'claimed')
    return warning(input.setupUnfinished ? 'controllers.enrolling' : 'connectivity.untrusted');
  if (controller.connectivity === 'stale' || controller.connectivity === 'runtime_check')
    return warning(`connectivity.${controller.connectivity}`);
  if (runtimeUpdatePending(controller, input.status)) return warning('connectivity.runtime_update');
  if (controller.connectivity !== 'online') return { key: `connectivity.${controller.connectivity}`, color: 'default' };
  return onlineStatusLabel(input);
}
