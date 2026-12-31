// What of filament, movement and heat this person can do at this printer now. The server decides; this only keeps
// away what it would refuse anyway.
import type { MachineView } from '../../api';

const FREE = ['idle', 'finished', 'cancelled', 'failed'];

/** Nothing prints and nothing is about to: the only time the axes may be moved. */
export const isFree = ({ state }: MachineView): boolean => state !== null && FREE.includes(state);

export const canHandle = (view: MachineView): boolean =>
  view.rights.control &&
  view.online &&
  view.controllable &&
  !view.starting &&
  (isFree(view) || view.state === 'paused');

/** The changer or the filament path is at work: further filament and movement commands would be refused. */
export const isWorking = ({ filament }: MachineView): boolean =>
  filament.operation !== null || filament.changers.some((changer) => changer.drying?.active);

export const offersFilament = ({ capabilities }: MachineView): boolean =>
  (['load', 'slot-settings', 'rfid', 'drying', 'filament-retry', 'extrude'] as const).some((name) =>
    capabilities.includes(name),
  );

export const offersMachine = ({ capabilities }: MachineView): boolean =>
  (['extrude', 'move', 'nozzle-heat', 'bed-heat'] as const).some((name) => capabilities.includes(name));
