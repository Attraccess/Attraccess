import type { DraftChange } from './draft';

/** Changes one list or field of a draft, for the section that shows it. */
export const changerOf =
  <Draft>(change: DraftChange<Draft>) =>
  <Key extends keyof Draft>(key: Key) =>
  (update: (value: Draft[Key]) => Draft[Key]): void =>
    change((draft) => ({ ...draft, [key]: update(draft[key]) }));
