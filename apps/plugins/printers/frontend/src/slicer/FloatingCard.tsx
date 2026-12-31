import type { ReactNode } from 'react';

/** A card over the plate. */
export function FloatingCard({
  children,
  className = '',
  label,
  dataCy,
}: {
  children: ReactNode;
  className?: string;
  /** Names it for screen readers. */
  label?: string;
  dataCy?: string;
}) {
  return (
    <div
      role={label ? 'group' : undefined}
      aria-label={label}
      data-cy={dataCy}
      className={`pr:pointer-events-auto pr:rounded-2xl pr:border pr:border-border pr:bg-surface pr:shadow-lg ${className}`}
    >
      {children}
    </div>
  );
}
