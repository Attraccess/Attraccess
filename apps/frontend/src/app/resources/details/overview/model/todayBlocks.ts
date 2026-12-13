export interface SessionSpan {
  id?: number;
  startTime: string | Date;
  /** Absent while the session runs. */
  endTime?: string | Date | null;
}

export interface ActiveSpan {
  id?: number;
  startTime: string | Date;
  userId?: number | null;
}

export interface DayBlock {
  key: string;
  from: Date;
  to: Date;
  /** Position within the day, 0 to 100. */
  startPct: number;
  endPct: number;
  running: boolean;
  /** The running session is the viewer's own. */
  mine: boolean;
}

export interface DayBounds {
  start: Date;
  end: Date;
}

/** Local midnight of `day`, and of the day after it (DST days are 23 or 25 hours long). */
export function dayBounds(day: Date): DayBounds {
  return {
    start: new Date(day.getFullYear(), day.getMonth(), day.getDate()),
    end: new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1),
  };
}

/** Where `time` sits within the day, 0 to 100, measured in the day's real length. */
export function dayPct(day: DayBounds, time: number): number {
  return ((time - day.start.getTime()) / (day.end.getTime() - day.start.getTime())) * 100;
}

/**
 * The positions of the local times 00:00, 06:00, 12:00, 18:00 and 24:00 on the track. On a DST day they are not
 * 25 % apart: 06:00 comes after 5 or 7 hours, like the sessions placed by their real time.
 */
export function hourMarks(day: DayBounds, hours: readonly number[] = [0, 6, 12, 18, 24]) {
  const { start } = day;
  return hours.map((hour) => {
    const at = new Date(start.getFullYear(), start.getMonth(), start.getDate(), hour);
    return { hour, at, pct: dayPct(day, at.getTime()) };
  });
}

function clipToDay(day: DayBounds, key: string, from: number, to: number, running: boolean, mine: boolean) {
  const start = Math.max(from, day.start.getTime());
  const end = Math.min(to, day.end.getTime());
  if (end <= start && !(running && end === start)) return null;
  const block: DayBlock = {
    key,
    from: new Date(start),
    to: new Date(end),
    startPct: dayPct(day, start),
    endPct: dayPct(day, end),
    running,
    mine,
  };
  return block;
}

/** The ids of the finished sessions, so a session the active list still shows is not drawn twice. */
export function finishedIds(history: readonly SessionSpan[]): ReadonlySet<number> {
  return new Set(history.flatMap((session) => (session.endTime && session.id !== undefined ? [session.id] : [])));
}

/** Finished sessions of `day`, clipped to 00:00 to 24:00; those that ended before midnight are dropped. */
export function finishedBlocks(history: readonly SessionSpan[], day: DayBounds): DayBlock[] {
  const blocks: DayBlock[] = [];
  history.forEach((session, index) => {
    // A running session comes from the active list, which grows it to now.
    if (!session.endTime) return;
    const key = `h${session.id ?? index}`;
    const block = clipToDay(
      day,
      key,
      new Date(session.startTime).getTime(),
      new Date(session.endTime).getTime(),
      false,
      false,
    );
    if (block) blocks.push(block);
  });
  return blocks;
}

/**
 * Running sessions grow from their start (or midnight) to `now`. One that the history already shows as finished is
 * left out: the active list is a moment behind.
 */
export function runningBlocks(
  active: readonly ActiveSpan[],
  now: Date,
  viewerId?: number,
  finished: ReadonlySet<number> = new Set(),
): DayBlock[] {
  const day = dayBounds(now);
  const blocks: DayBlock[] = [];
  active.forEach((session, index) => {
    if (session.id !== undefined && finished.has(session.id)) return;
    const mine = viewerId !== undefined && session.userId === viewerId;
    const block = clipToDay(
      day,
      `a${session.id ?? index}`,
      new Date(session.startTime).getTime(),
      now.getTime(),
      true,
      mine,
    );
    if (block) blocks.push(block);
  });
  return blocks;
}

/**
 * Today's sessions as blocks on a 0 to 100 track. Finished sessions are clipped to today 00:00 to 24:00 (those that
 * ended before midnight are dropped); the running ones come from `active` and grow to `now`. Carries no names.
 */
export function buildTodayBlocks(
  history: readonly SessionSpan[],
  active: readonly ActiveSpan[],
  now: Date,
  viewerId?: number,
): DayBlock[] {
  return [...finishedBlocks(history, dayBounds(now)), ...runningBlocks(active, now, viewerId, finishedIds(history))];
}
