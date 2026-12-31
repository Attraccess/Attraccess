import { INK, OUTLINE, UNKNOWN } from './drawing';

/** The end of the lines: the nozzle, with the filament that is in it. */
export function Nozzle({ color, isLoaded }: { color: string | null; isLoaded: boolean }) {
  return (
    <svg
      viewBox="0 0 44 40"
      // Its middle lies where the lines end, at a twentieth of the width.
      className="pr:ml-[calc(5%-30px)] pr:w-9 pr:shrink-0"
      aria-hidden
    >
      <path d="M6 0h32v18l-9 8v5l-4 7h-6l-4-7v-5l-9-8z" fill={INK} />
      <circle cx="22" cy="11" r="6" fill={isLoaded ? (color ?? UNKNOWN) : 'var(--surface)'} stroke={OUTLINE} />
    </svg>
  );
}
