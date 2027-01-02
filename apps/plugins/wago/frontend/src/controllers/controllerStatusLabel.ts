import type { WagoController } from '../api/client';

export interface ControllerStatusLabel {
  /** Translation key of the label. */
  key: string;
  color: 'success' | 'warning' | 'default';
}

const warning = (key: string): ControllerStatusLabel => ({ key, color: 'warning' });

/**
 * The one status a controller shows. Registration comes first, then a controller that does not respond, then any other
 * connection state, and only for an online controller an incompatibility or an unfinished setup.
 */
export function controllerStatusLabel(controller: WagoController, setupUnfinished: boolean): ControllerStatusLabel {
  if (controller.trustState !== 'claimed')
    return warning(setupUnfinished ? 'controllers.enrolling' : 'connectivity.untrusted');
  if (controller.connectivity === 'stale') return warning('connectivity.stale');
  if (controller.connectivity !== 'online') return { key: `connectivity.${controller.connectivity}`, color: 'default' };
  if (controller.compatibilityError) return warning('controllers.attention');
  if (setupUnfinished) return warning('controllers.setupPending');
  return { key: 'connectivity.online', color: 'success' };
}
