// What of filament, movement and heat this person can do at this printer now. The server decides; this only keeps
// away what it would refuse anyway.

/** As much of the view of a printer as the rules below look at; the page and the reader have it from the API. */
interface AnyView {
  online: boolean;
  controllable: boolean;
  starting: boolean;
  state: string | null;
  rights: { control: boolean };
  capabilities: readonly string[];
  materials: readonly unknown[];
  filament: {
    operation: unknown;
    changers: readonly { drying: { active: boolean } | null }[];
    problem: { answers: readonly string[] } | null;
  };
}

const FREE = ['idle', 'finished', 'cancelled', 'failed'];

/** Nothing prints and nothing is about to: the only time the axes may be moved. */
export const isFree = ({ state }: AnyView): boolean => state !== null && FREE.includes(state);

export const canHandle = (view: AnyView): boolean =>
  view.rights.control &&
  view.online &&
  view.controllable &&
  !view.starting &&
  (isFree(view) || view.state === 'paused');

/** A change of filament runs or waits for an answer: the printer sets the nozzle itself and takes nothing else. */
export const isChanging = ({ filament }: AnyView): boolean =>
  filament.operation !== null || !!filament.problem?.answers.includes('abort');

/** The changer or the filament path is at work: further filament and movement commands would be refused. */
export const isWorking = (view: AnyView): boolean =>
  isChanging(view) || view.filament.changers.some((changer) => changer.drying?.active);

export type TileScreen = 'print' | 'filament' | 'heat' | 'move';

const can = ({ capabilities }: AnyView, ...names: string[]): boolean =>
  names.some((name) => capabilities.includes(name));

/** The screens of the printer that have something for this person: what is not offered has no button. */
export function screensOf(view: AnyView): TileScreen[] {
  if (!view.online) return ['print'];
  const inCharge = view.rights.control && view.controllable;
  const filament =
    view.materials.length > 0 || (inCharge && can(view, 'load', 'slot-settings', 'rfid', 'drying', 'extrude'));
  return [
    'print',
    ...(filament ? (['filament'] as const) : []),
    ...(inCharge && can(view, 'nozzle-heat', 'bed-heat', 'extrude') ? (['heat'] as const) : []),
    ...(inCharge && can(view, 'move') ? (['move'] as const) : []),
  ];
}

/** Whether filament can be loaded, unloaded and described right now. */
export const isReady = (view: AnyView): boolean => canHandle(view) && !isWorking(view);
