import type { PropsWithChildren } from 'react';

/**
 * A list row that grows in while `entering` and collapses while `leaving` (Calm and Full; see useLeavingItems). Uses
 * the grid 0fr → 1fr trick, so no height is measured; the content is clipped only during those moves, so focus rings
 * at the row's edges show at rest. A leaving row is inert: out of the tab order and hidden from assistive technology.
 * The row must be a direct child of a `ul`.
 */
export function GrowRow({
  leaving,
  entering,
  className,
  children,
  'data-cy': dataCy,
}: PropsWithChildren<{ leaving?: boolean; entering?: boolean; className?: string; 'data-cy'?: string }>) {
  return (
    <li
      className="motion-grow"
      data-leaving={leaving ? 'true' : undefined}
      data-entering={entering && !leaving ? 'true' : undefined}
      inert={leaving || undefined}
      data-cy={dataCy}
    >
      <div className={className}>{children}</div>
    </li>
  );
}
