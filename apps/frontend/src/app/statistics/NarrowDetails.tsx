import { Fragment, ReactNode } from 'react';

interface NarrowDetailsProps {
  /** The figures of the columns that do not fit: label and value. */
  items: [label: string, value: ReactNode][];
  /** Hides the line once the columns are shown; a full class name, so Tailwind finds it. */
  className: string;
}

/** Keeps the figures of hidden columns readable in a narrow table, as a line in the row header. */
export function NarrowDetails({ items, className }: Readonly<NarrowDetailsProps>) {
  return (
    <span className={`block text-xs font-normal text-muted ${className}`}>
      {items.map(([label, value], index) => (
        <Fragment key={label}>
          {index > 0 && ' · '}
          {label}: {value}
        </Fragment>
      ))}
    </span>
  );
}
