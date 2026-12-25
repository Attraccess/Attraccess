// Which loaded slot a colour of a model gets by itself; the editor shows the same choice the server makes.
import type { FilamentSlot } from './types';

const rgb = (color: string): number[] => [1, 3, 5].map((at) => Number.parseInt(color.slice(at, at + 2), 16) || 0);

const distance = (a: string, b: string): number =>
  rgb(a).reduce((sum, value, index) => sum + (value - rgb(b)[index]) ** 2, 0);

/** The slot that looks most like `color`, or the first one; null without slots. */
export function autoSlot(color: string | null, slots: readonly FilamentSlot[]): number | null {
  if (slots.length === 0) return null;
  if (!color) return slots[0].slot;
  const score = (slot: FilamentSlot) => (slot.color ? distance(slot.color, color) : Number.MAX_SAFE_INTEGER);
  return [...slots].sort((a, b) => score(a) - score(b))[0].slot;
}
