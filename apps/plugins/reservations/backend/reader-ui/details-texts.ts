import type { ReaderUiCapabilities, ReaderUiNode } from '@attraccess/plugins-backend-sdk';
import { pick } from '../notifications/format';
import type { ReservationRow } from '../storage/reservation-table';
import { fit, readerTime, type ReaderClock } from './texts';

/**
 * Whether the reader takes a text in its status line and one on its card, and shows plugin buttons as tiles. Same rule
 * as the SDK's `supportsReaderDetailsTexts`, which a server older than this plugin does not have yet.
 */
export const takesDetailsTexts = (capabilities: ReaderUiCapabilities | null): boolean =>
  (capabilities?.details?.version ?? 0) >= 1;

const SHORT_NAME_MAX = 12;

/** "Kim" of "Kim Sommer". An initial or a title ("K.", "Dr.") keeps the word after it. */
export function shortName(name: string): string {
  const words = name.split(' ');
  const last = words.findIndex((word) => !word.endsWith('.'));
  const short = words.slice(0, last < 0 ? words.length : last + 1).join(' ');
  return short.length <= SHORT_NAME_MAX ? short : `${fit(short, SHORT_NAME_MAX - 3)}...`;
}

/** What the resource page says about the bookings in its own places: the status line and the card. */
export interface DetailsTexts {
  /** Continues the reader's "Available, …"; at most 24 characters. */
  status?: string;
  /** The booking of someone else is running: the line says only that, as a warning. */
  isTaken?: boolean;
  card: string;
}

/** The status line as a node: a running booking of someone else is a warning, everything else plain text. */
export const statusNode = (text: string, isTaken = false): ReaderUiNode =>
  isTaken ? { t: 'badge', text, tone: 'warning' } : { t: 'text', text };

interface Facts {
  /** The booking the page is about; none on a shared machine with enough free slots. */
  subject?: ReservationRow;
  isOwn: boolean;
  /** Until when the subject has to be checked in, while that is open. */
  checkInBy?: Date;
  /** The next booking of someone else that a running session has to make room for. */
  next?: ReservationRow;
  sessionActive: boolean;
  /** A machine with several places: a session does not say that it is taken. */
  isShared: boolean;
  nameOf: (booking: ReservationRow) => Promise<string | undefined>;
  clock: ReaderClock;
}

const reservedUntil = (end: string, { lang }: ReaderClock) =>
  pick(lang, `reserved until ${end}`, `reserviert bis ${end}`);

/** While somebody uses the resource the card is about that session: one short fact beside it. */
async function duringSession({
  subject,
  isOwn,
  next,
  isShared,
  nameOf,
  clock,
}: Facts): Promise<DetailsTexts | undefined> {
  const begun = (booking: ReservationRow) => booking.startTime.getTime() <= clock.now.getTime();
  const until = (booking: ReservationRow) => readerTime(booking.endTime, clock);
  if (subject && !isOwn && begun(subject)) {
    return {
      // It holds the last free place, so "available" would be wrong.
      ...(isShared ? { status: reservedUntil(until(subject), clock), isTaken: true } : {}),
      card: pick(clock.lang, `Reserved until ${until(subject)}`, `Reserviert bis ${until(subject)}`),
    };
  }
  const coming = next ?? (isOwn ? undefined : subject);
  if (coming) {
    const holder = await nameOf(coming);
    const start = readerTime(coming.startTime, clock);
    return {
      card: holder
        ? pick(clock.lang, `${shortName(holder)} from ${start}`, `${shortName(holder)} ab ${start}`)
        : pick(clock.lang, `Reserved from ${start}`, `Reserviert ab ${start}`),
    };
  }
  // The session can be somebody else's, so the line says whose booking it is.
  return subject && { card: pick(clock.lang, `Yours until ${until(subject)}`, `Für dich bis ${until(subject)}`) };
}

async function whileFree({ subject, isOwn, checkInBy, nameOf, clock }: Facts): Promise<DetailsTexts | undefined> {
  if (!subject) return undefined;
  const { lang } = clock;
  const start = readerTime(subject.startTime, clock);
  const end = readerTime(subject.endTime, clock);
  const checkIn = checkInBy && readerTime(checkInBy, clock);
  if (isOwn) {
    return {
      status: pick(lang, `yours until ${end}`, `für dich bis ${end}`),
      card: checkIn
        ? pick(lang, `Your booking, check in by ${checkIn}`, `Deine Buchung, Check-in bis ${checkIn}`)
        : pick(lang, `Your booking ${start}-${end}`, `Deine Buchung ${start}-${end}`),
    };
  }
  const holder = await nameOf(subject);
  const by = holder ? pick(lang, ` by ${shortName(holder)}`, ` von ${shortName(holder)}`) : '';
  if (subject.startTime.getTime() > clock.now.getTime()) {
    return {
      status: pick(lang, `free until ${start}`, `frei bis ${start}`),
      card: pick(lang, `Then reserved${by} until ${end}`, `Dann reserviert${by} bis ${end}`),
    };
  }
  return {
    status: reservedUntil(end, clock),
    isTaken: true,
    card: checkIn
      ? pick(lang, `Reserved${by}, check in by ${checkIn}`, `Reserviert${by}, Check-in bis ${checkIn}`)
      : pick(lang, `Reserved${by} ${start}-${end}`, `Reserviert${by} ${start}-${end}`),
  };
}

/** The texts for the page, or undefined when a count of reserved slots is all there is to say. */
export const detailsTexts = (facts: Facts): Promise<DetailsTexts | undefined> =>
  facts.sessionActive ? duringSession(facts) : whileFree(facts);
