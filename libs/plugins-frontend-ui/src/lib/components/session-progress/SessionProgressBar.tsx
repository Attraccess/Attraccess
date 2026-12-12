import { useMotionLevel } from '../../motion/useMotionLevel';
import { useNow } from '../../hooks/useNow';
import { sessionProgress } from './sessionProgress';

interface SessionProgressBarProps {
  startedAt: Date | string;
  /** The session's `autoEndAt`; extending a session moves it and the bar follows at once. */
  endsAt: Date | string;
  /** Accessible name, for example "Time until automatic stop". */
  label: string;
  /** The text next to the bar already says it: hide the bar from assistive technology instead of announcing it twice. */
  decorative?: boolean;
  className?: string;
}

/**
 * A thin bar that fills until a session's automatic end. At Full it updates every second and eases linearly, so it
 * never ticks; at Calm and Off it moves in steps of at most every 30 s without easing.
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
  const value = Math.round(sessionProgress(new Date(startedAt), new Date(endsAt), now) * 10) / 10;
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
          })}
      className={`h-1 w-full overflow-hidden rounded-full bg-default ${className ?? ''}`}
      data-cy="session-progress"
    >
      <div className="motion-creep h-full rounded-full bg-accent" style={{ width: `${value}%` }} />
    </div>
  );
}
