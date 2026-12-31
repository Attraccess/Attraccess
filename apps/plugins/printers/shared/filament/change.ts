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
const UNLOAD: Step[] = ['heating', 'cutting', 'unloading'];

/** `operation.slot` is where the filament comes from; nothing or the loaded slot itself means that it is taken out. */
export function changeOf(
  operation: { step: Step; slot: number | null },
  slots: readonly { slot: number; active?: boolean }[],
): FilamentChange {
  const { step } = operation;
  const target = slots.find(({ slot }) => slot === operation.slot);
  const comesIn = step === 'loading' || step === 'purging' || (!!target && !target.active);
  if (comesIn && step === 'unloading')
    // The old filament goes first.
    return { kind: 'load', steps: ['heating', 'unloading', 'loading', 'purging'], current: 1 };
  const [kind, steps] = comesIn ? (['load', LOAD] as const) : (['unload', UNLOAD] as const);
  const current = steps.indexOf(step);
  if (current >= 0) return { kind, steps, current };
  const isChange = !!target && (step === 'working' || step === 'switching');
  return { kind: isChange ? kind : 'other', steps: [], current: 0 };
}
