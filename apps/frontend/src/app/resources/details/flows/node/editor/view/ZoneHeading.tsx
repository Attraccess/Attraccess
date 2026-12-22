import type { ReactNode } from 'react';

interface Props {
  id: string;
  icon: ReactNode;
  label: string;
  /** At the right of the row, e.g. the Tree/JSON toggle. */
  extra?: ReactNode;
}

/** The heading row of the Input or Output column: a small uppercase label with its icon. */
export function ZoneHeading({ id, icon, label, extra }: Readonly<Props>) {
  return (
    <div className="flex min-h-8 items-center justify-between gap-2">
      <h3 id={id} className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.2em] text-muted">
        {icon}
        {label}
      </h3>
      {extra}
    </div>
  );
}
