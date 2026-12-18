import { formatTime } from '../notifications/format';
import type { ReaderClock } from '../reader-ui/texts';
import { screenTexts as t } from './texts';

/**
 * What the button that books or saves says: reserve or request, save or request. The button that opens the review and
 * the review's own confirm use it both, so they never disagree. Without a start there is nothing to book yet.
 */
export function submitLabel(
  clock: ReaderClock,
  { changing, needsApproval, start }: { changing: boolean; needsApproval: boolean; start?: Date },
): string {
  if (changing) return needsApproval ? t.requestNewTime(clock) : t.saveNewTime(clock);
  if (!start) return t.reserveButton(clock);
  return (needsApproval ? t.requestAt : t.reserveAt)(formatTime(start, clock), clock);
}
