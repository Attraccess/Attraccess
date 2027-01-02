import { isChanging, isMoving } from '../../../shared/machine/canHandle';
import type { MachineView } from '../api';
import { isRunning } from '../shared/format';

/**
 * Why nothing can be printed on this printer now, as a key of the translations; null when it can. A missing session is
 * no reason: the print dialog starts one.
 */
export function printObstacle(resourceId: number | null, view: MachineView | null | undefined): string | null {
  if (resourceId === null) return 'noResource';
  // The person may not see the printer on its resource.
  if (view === null) return 'notAllowed';
  if (view === undefined) return 'unknown';
  if (!view.online) return 'offline';
  if (!view.controllable || !view.capabilities.includes('start')) return 'unsupported';
  if (view.starting === 'unconfirmed') return 'unconfirmed';
  if (view.starting || isRunning(view.state)) return 'busy';
  if (view.state === 'error') return 'fault';
  if (isChanging(view)) return view.filament.problem ? 'filamentHelp' : isMoving(view) ? 'filament' : 'moment';
  return view.rights.start || (!view.rights.hasSession && view.rights.mayPrint) ? null : 'notAllowed';
}
