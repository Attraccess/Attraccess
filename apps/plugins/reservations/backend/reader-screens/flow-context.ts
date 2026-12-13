import type { ReservationActor } from '../reservations/actor';
import type { ReaderClock } from '../reader-ui/texts';
import { fit, readerText } from '../reader-ui/texts';

/** Who books what, and how the reader writes it. Built anew for every tap. */
export interface FlowContext {
  actor: ReservationActor;
  resourceId: number;
  resourceName: string;
  isDoor: boolean;
  clock: ReaderClock;
}

const NAME_MAX = 60;

/** The resource's name for a title or text with `around` other characters, at most `max` in total. */
export const nameWithin = (ctx: FlowContext, max: number, around = 0): string => {
  const name = readerText(ctx.resourceName);
  const limit = Math.min(NAME_MAX, max - around);
  return name.length <= limit ? name : `${fit(name, limit - 3)}...`;
};
