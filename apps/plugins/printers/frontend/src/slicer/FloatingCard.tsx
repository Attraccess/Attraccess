import type { ReactNode, Ref } from 'react';

/** A card over the plate. */
export function FloatingCard({
  children,
  className = '',
  label,
  dataCy,
  ref,
}: {
  children: ReactNode;
  className?: string;
  /** Names it for screen readers. */
  label?: string;
  dataCy?: string;
  ref?: Ref<HTMLDivElement>;
}) {
  return (
    <div
      ref={ref}
      role={label ? 'group' : undefined}
      aria-label={label}
      data-cy={dataCy}
      className={`pr:pointer-events-auto pr:rounded-2xl pr:border pr:border-border pr:bg-surface pr:shadow-lg ${className}`}
    >
      {children}
    </div>
  );
}
