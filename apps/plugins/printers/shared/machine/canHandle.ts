// What of filament, movement and heat this person can do at this printer now. The server decides; this only keeps
// away what it would refuse anyway.

/** As much of the view of a printer as the rules below look at; the page and the reader have it from the API. */
interface AnyView {
  online: boolean;
  controllable: boolean;
  starting: string | null;
  state: string | null;
  rights: { control: boolean };
  capabilities: readonly string[];
  materials: readonly unknown[];
  filament: {
    operation: { step: string } | null;
    changers: readonly { drying: { active: boolean } | null }[];
    problem: { answers: readonly string[] } | null;
  };
}

const FREE = ['idle', 'finished', 'cancelled', 'failed'];

/** Nothing prints and nothing is about to: the only time the axes may be moved. */
export const isFree = ({ state }: Pick<AnyView, 'state'>): boolean => state !== null && FREE.includes(state);

export const canHandle = (view: AnyView): boolean =>
  view.rights.control &&
  view.online &&
  view.controllable &&
  !view.starting &&
  (isFree(view) || view.state === 'paused');

/** A change of filament runs or waits for an answer: the printer sets the nozzle itself and takes nothing else. */
export const isChanging = ({ filament }: Pick<AnyView, 'filament'>): boolean =>
  filament.operation !== null || !!filament.problem?.answers.includes('abort');

/** Filament is on its way, rather than that its tag is read or the axes find their start. */
export const isMoving = ({ filament: { operation } }: Pick<AnyView, 'filament'>): boolean =>
  operation !== null && !['reading', 'homing'].includes(operation.step);

/** The changer or the filament path is at work: further filament and movement commands would be refused. */
export const isWorking = (view: AnyView): boolean =>
  isChanging(view) || view.filament.changers.some((changer) => changer.drying?.active);

/** What goes on beside or before a print. */
export type Work = 'needsHelp' | 'homing' | 'reading' | 'changing' | 'drying';

/**
 * What to call the printer by, before its plain state. While it prints it changes filament by itself, and drying says
 * nothing about a print that runs or went wrong.
 */
export function workOf(view: Pick<AnyView, 'online' | 'state' | 'filament'>): Work | null {
  const { operation, problem, changers } = view.filament;
  if (!view.online) return null;
  if (problem) return 'needsHelp';
  if (operation && (isFree(view) || view.state === 'paused'))
    return operation.step === 'homing' || operation.step === 'reading' ? operation.step : 'changing';
  return isFree(view) && view.state !== 'failed' && changers.some(({ drying }) => drying?.active) ? 'drying' : null;
}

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

/** Whether the axes may be moved right now, once somebody said that nothing is in the way. */
export const mayMoveAxes = (view: AnyView): boolean => isFree(view) && isReady(view);

/** Whether filament can be loaded, unloaded and described right now. */
export const isReady = (view: AnyView): boolean => canHandle(view) && !isWorking(view);
