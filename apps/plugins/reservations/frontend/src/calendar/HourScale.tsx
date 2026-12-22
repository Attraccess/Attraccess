import type { HourWindow } from './calendarPeriod';

const hourLabel = (hour: number) => `${String(hour).padStart(2, '0')}:00`;

/** The hours of a day timeline, left to right; decorative (each booking names its own time). */
export function HourScale({ window }: Readonly<{ window: HourWindow }>) {
  const hours = Array.from({ length: window.last - window.first }, (_, i) => window.first + i);
  return (
    <div aria-hidden className="rv:flex rv:text-xs rv:text-muted">
      {hours.map((hour) => (
        <span key={hour} className="rv:flex-1 rv:truncate rv:border-l rv:border-separator rv:pl-1">
          {hourLabel(hour)}
        </span>
      ))}
    </div>
  );
}
