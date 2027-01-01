// The steps of a change of filament, as far as a printer goes through them one by one.

type Step =
  'heating' | 'cutting' | 'loading' | 'unloading' | 'purging' | 'reading' | 'switching' | 'homing' | 'working';

export interface FilamentChange {
  /** `other`: neither comes in nor goes out, such as reading a tag. */
  kind: 'load' | 'unload' | 'other';
  /** Empty when the printer does not tell where it is. */
  steps: Step[];
  /** Where in `steps` the printer is. */
  current: number;
}

const LOAD: Step[] = ['heating', 'cutting', 'loading', 'purging'];
/** The old filament goes first; cutting it is a part of that. */
const REPLACE: Step[] = ['heating', 'unloading', 'loading', 'purging'];
const UNLOAD: Step[] = ['heating', 'cutting', 'unloading'];

/** `operation.slot` is where the filament comes from; nothing or the loaded slot itself means that it is taken out. */
export function changeOf(
  operation: { step: Step; slot: number | null },
  slots: readonly { slot: number; active?: boolean }[],
): FilamentChange {
  const { step } = operation;
  const target = slots.find(({ slot }) => slot === operation.slot);
  const comesIn = step === 'loading' || step === 'purging' || (!!target && !target.active);
  const replaces = slots.some(({ slot, active }) => active && slot !== operation.slot);
  const [kind, steps] = comesIn ? (['load', replaces ? REPLACE : LOAD] as const) : (['unload', UNLOAD] as const);
  // Each way has one step for what has to go first, so that the steps do not change their names under way.
  const first = steps === REPLACE ? 'unloading' : 'cutting';
  const isFirst = steps !== UNLOAD && (step === 'cutting' || step === 'unloading');
  const current = steps.indexOf(isFirst ? first : step);
  if (current >= 0) return { kind, steps, current };
  const isChange = !!target && (step === 'working' || step === 'switching');
  return { kind: isChange ? kind : 'other', steps: [], current: 0 };
}

/** What a change does with the filament of this slot; null when it stays where it is. */
export function moveOf(
  slot: { slot: number; active?: boolean },
  operation: { step: Step; slot: number | null } | null,
  slots: readonly { slot: number; active?: boolean }[],
): 'load' | 'unload' | null {
  const kind = operation ? changeOf(operation, slots).kind : 'other';
  if (!operation || kind === 'other') return null;
  if (operation.slot === slot.slot) return kind;
  // Whatever is in the print head has to leave it. A printer that does not say which slot it loads may mean this one.
  return slot.active && (kind === 'unload' || operation.slot !== null) ? 'unload' : null;
}
