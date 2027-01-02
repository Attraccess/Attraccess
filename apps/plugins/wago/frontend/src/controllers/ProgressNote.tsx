import { Spinner } from '@heroui/react';

/** A small line that says what is being loaded or changed. */
export function ProgressNote({ text }: { text: string }) {
  return (
    <span role="status" className="wg:flex wg:items-center wg:gap-2 wg:text-sm wg:text-muted">
      <Spinner size="sm" aria-hidden />
      {text}
    </span>
  );
}
