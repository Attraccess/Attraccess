import type { CommunityComparisonDto } from './dtos/usageStatistics.dto';
import { median, percentAbove, roundTo } from './usage-statistics';

/** With fewer active people, a member could work out what one other person did. */
export const MIN_MEMBERS_FOR_COMPARISON = 5;

/** A shorter range would show members who was in the workshop on a given day. 28 days fit every full month. */
export const MIN_COMPARISON_DURATION_MS = 27.5 * 24 * 60 * 60_000;

/**
 * Exact figures would give single sessions away: two ranges that differ by an hour differ by what one person did in
 * it. So the comparison has no totals, and everything in it is rounded.
 */
const COMPARISON_STEPS = { members: 5, sessions: 1, minutes: 60, percent: 10 };

export function communityComparison(
  everybody: { userId: number; sessions: number; minutes: number }[],
  userId: number,
): CommunityComparisonDto | null {
  const own = everybody.find((person) => person.userId === userId);
  // Counts the others, so the person's own sessions cannot lift a small group over the limit.
  const others = everybody.length - (own ? 1 : 0);
  if (others < MIN_MEMBERS_FOR_COMPARISON) return null;

  const sessions = everybody.map((person) => person.sessions);
  const minutes = everybody.map((person) => person.minutes);
  return {
    activeMembersAtLeast: Math.floor(everybody.length / COMPARISON_STEPS.members) * COMPARISON_STEPS.members,
    medianSessions: roundTo(median(sessions), COMPARISON_STEPS.sessions),
    medianMinutes: roundTo(median(minutes), COMPARISON_STEPS.minutes),
    moreSessionsThanPercent: own ? roundTo(percentAbove(own.sessions, sessions), COMPARISON_STEPS.percent) : 0,
    moreMinutesThanPercent: own ? roundTo(percentAbove(own.minutes, minutes), COMPARISON_STEPS.percent) : 0,
  };
}
