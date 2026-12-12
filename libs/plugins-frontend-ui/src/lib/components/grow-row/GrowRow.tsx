import type { PropsWithChildren } from 'react';

/**
 * A list row that grows in when it appears and collapses when `leaving` (Calm and Full; see useLeavingItems). Uses the
 * grid 0fr → 1fr trick, so no height is measured. The row must be a direct child of a `ul`.
 */
export function GrowRow({
  leaving,
  className,
  children,
  'data-cy': dataCy,
}: PropsWithChildren<{ leaving?: boolean; className?: string; 'data-cy'?: string }>) {
  return (
    <li
      className="motion-grow"
      data-leaving={leaving ? 'true' : undefined}
      aria-hidden={leaving ? true : undefined}
      data-cy={dataCy}
    >
      <div className={className}>{children}</div>
    </li>
  );
}
