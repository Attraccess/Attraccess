import { Label } from '@heroui/react';
import type { ReactNode } from 'react';

interface Props {
  /** Left out for a field without a visible label, e.g. in a list row. */
  label?: ReactNode;
  id?: string;
  /** Called when the label is clicked, e.g. to focus the field it names. */
  onLabelClick?: () => void;
  isRequired?: boolean;
  /** Small buttons at the right end of the row, e.g. "Insert value". */
  actions?: ReactNode;
}

/** The first row of a field: its label, and buttons that act on the field at the right. */
export function FieldLabelRow({ label, id, onLabelClick, isRequired, actions }: Readonly<Props>) {
  if (!label && !actions) return null;
  const labelElement = label ? (
    <Label id={id} isRequired={isRequired} onClick={onLabelClick}>
      {label}
    </Label>
  ) : null;
  if (!actions) return labelElement;
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      {labelElement}
      <div className="ms-auto flex items-center gap-1">{actions}</div>
    </div>
  );
}
