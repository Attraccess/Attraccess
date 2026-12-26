import { useEffect } from 'react';

interface Props {
  /** The number the amount field shows, NaN when it is empty. */
  amount: number;
  onChange: (amount: number) => void;
}

/** Reports what a NumberField shows while it is typed in; the field's own onChange waits until it is left. */
export function ShownAmountReporter({ amount, onChange }: Readonly<Props>) {
  useEffect(() => onChange(amount), [amount, onChange]);
  return null;
}
