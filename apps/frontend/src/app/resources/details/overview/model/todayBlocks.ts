export interface SessionSpan {
  startTime: string | Date;
  /** Absent while the session runs. */
  endTime?: string | Date | null;
}

export interface ActiveSpan {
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

/** Local midnight of `day`, and of the day after it (DST days are 23 or 25 hours long). */
export function dayBounds(day: Date): { start: Date; end: Date } {
  return {
    start: new Date(day.getFullYear(), day.getMonth(), day.getDate()),
    end: new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1),
  };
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
  const { start: dayStart, end: dayEnd } = dayBounds(now);
  const length = dayEnd.getTime() - dayStart.getTime();
  const pct = (time: number) => ((time - dayStart.getTime()) / length) * 100;
  const block = (key: string, from: number, to: number, running: boolean, mine: boolean): DayBlock | null => {
    const start = Math.max(from, dayStart.getTime());
    const end = Math.min(to, dayEnd.getTime());
    if (end <= start && !(running && end === start)) return null;
    return { key, from: new Date(start), to: new Date(end), startPct: pct(start), endPct: pct(end), running, mine };
  };

  const blocks: DayBlock[] = [];
  history.forEach((session, index) => {
    if (!session.endTime) return;
    const done = block(
      `h${index}`,
      new Date(session.startTime).getTime(),
      new Date(session.endTime).getTime(),
      false,
      false,
    );
    if (done) blocks.push(done);
  });
  active.forEach((session, index) => {
    const running = block(
      `a${index}`,
      new Date(session.startTime).getTime(),
      now.getTime(),
      true,
      viewerId !== undefined && session.userId === viewerId,
    );
    if (running) blocks.push(running);
  });
  return blocks;
}
