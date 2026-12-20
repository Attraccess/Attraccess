import { cn } from '@heroui/react';
import { useFormatters } from '../lib/useFormatters';

interface Props {
  day: string;
  today: string;
  timezone: string | null;
  className?: string;
}

/** "Thu 17 Dec" above a calendar column; today's is highlighted. */
export function DayHeading({ day, today, timezone, className }: Readonly<Props>) {
  const format = useFormatters(timezone);
  return (
    <div
      role="columnheader"
      aria-current={day === today ? 'date' : undefined}
      className={cn(
        // Wraps rather than truncating: in narrow columns "Mon, Dec 21" becomes two lines, never "Mon, D…".
        'rv:px-2 rv:pb-1 rv:text-xs',
        day === today ? 'rv:font-semibold rv:text-accent' : 'rv:text-muted',
        className,
      )}
    >
      {format.dayKey(day)}
    </div>
  );
}
