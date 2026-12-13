import { useMotionLevel } from '../../motion/useMotionLevel';
import { useNow } from '../../hooks/useNow';
import { useFormatedDuration } from '../../hooks/useFormatedDuration';
import { sessionProgress } from './sessionProgress';

interface SessionProgressBarProps {
  startedAt: Date | string;
  /** The session's `autoEndAt`; extending a session moves it and the bar follows at once. */
  endsAt: Date | string;
  /**
   * Accessible name, for example "Time until automatic stop". Its value is read out as the time that is left
   * (`aria-valuetext`), which is what such a name asks for; `aria-valuenow` stays the share that has passed.
   */
  label: string;
  /** The text next to the bar already says it: hide the bar from assistive technology instead of announcing it twice. */
  decorative?: boolean;
  className?: string;
}

/**
 * A thin bar that fills until a session's automatic end. At Full it updates every second and eases linearly, so it
 * never ticks; at Calm and Off it moves in steps of at most every 30 s without easing. The fill is a full-width bar
 * moved with `transform` (composited, no layout per second), which also keeps its rounded tip.
 *
 * Not HeroUI's ProgressBar: its fill sets `width` with its own transition, the per-second layout this bar avoids.
 */
export function SessionProgressBar({
  startedAt,
  endsAt,
  label,
  decorative,
  className,
}: Readonly<SessionProgressBarProps>) {
  const { level } = useMotionLevel();
  const now = useNow(level === 'full' ? 1000 : 30_000);
  const end = new Date(endsAt);
  const value = sessionProgress(new Date(startedAt), end, now);
  const remaining = useFormatedDuration(Math.max(0, Math.ceil((end.getTime() - now.getTime()) / 60_000)));
  return (
    <div
      {...(decorative
        ? { 'aria-hidden': true }
        : {
            role: 'progressbar',
            'aria-label': label,
            'aria-valuemin': 0,
            'aria-valuemax': 100,
            'aria-valuenow': Math.round(value),
            'aria-valuetext': remaining,
          })}
      className={`h-1 w-full overflow-hidden rounded-full bg-default ${className ?? ''}`}
      data-cy="session-progress"
    >
      <div
        className="motion-creep h-full w-full rounded-full bg-accent"
        style={{ transform: `translateX(${(value - 100).toFixed(2)}%)` }}
        data-cy="session-progress-fill"
      />
    </div>
  );
}
