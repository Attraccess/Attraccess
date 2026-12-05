/** A Matter ID as Diagnostics shows it: `0x` and at least four upper-case hex digits (6 → `0x0006`). */
export const hexId = (id: number) => `0x${id.toString(16).toUpperCase().padStart(4, '0')}`;
