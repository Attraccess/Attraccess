import { Label } from '@heroui/react';
import type { ReactNode } from 'react';

interface Props {
  /** Left out for a field without a visible label, e.g. in a list row. */
  label?: ReactNode;
  id?: string;
  isRequired?: boolean;
  /** Small buttons at the right end of the row, e.g. "Insert value". */
  actions?: ReactNode;
}

/** The first row of a field: its label, and buttons that act on the field at the right. */
export function FieldLabelRow({ label, id, isRequired, actions }: Readonly<Props>) {
  if (!label && !actions) return null;
  if (!actions) {
    return (
      <Label id={id} isRequired={isRequired}>
        {label}
      </Label>
    );
  }
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      {label ? (
        <Label id={id} isRequired={isRequired}>
          {label}
        </Label>
      ) : null}
      <div className="ms-auto flex items-center gap-1">{actions}</div>
    </div>
  );
}
