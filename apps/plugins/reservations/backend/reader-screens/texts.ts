import { pick } from '../notifications/format';
import type { ReaderClock } from '../reader-ui/texts';

const text = (en: string, de: string) => (c: ReaderClock) => pick(c.lang, en, de);

/** Every fixed text of the reader's booking screens (Latin-1 only; German uses the formal address (Sie)). */
export const screenTexts = {
  reserveButton: text('Reserve', 'Reservieren'),
  yourBookings: text('Your bookings', 'Ihre Buchungen'),
  ownBookings: (count: number, c: ReaderClock) =>
    count === 1
      ? pick(c.lang, '1 booking of yours', '1 eigene Buchung')
      : pick(c.lang, `${count} bookings of yours`, `${count} eigene Buchungen`),
  reserveAnother: text('New booking', 'Neu reservieren'),
  allBookings: (count: number, c: ReaderClock) => pick(c.lang, `All ${count} bookings`, `Alle ${count} Buchungen`),
  running: text('Running', 'Läuft'),
  confirmed: text('Confirmed', 'Bestätigt'),
  waiting: text('Waiting for approval', 'Wartet auf Genehmigung'),
  newTimeWaiting: text('New time waiting for approval', 'Neue Zeit wartet auf Genehmigung'),

  reserveTitle: (name: string, c: ReaderClock) => pick(c.lang, `Reserve ${name}`, `${name} reservieren`),
  howLong: text('How long?', 'Wie lange?'),
  when: text('When?', 'Wann?'),
  otherTime: text('Other time', 'Andere Zeit'),
  reserveAt: (time: string, c: ReaderClock) => pick(c.lang, `Reserve ${time}`, `${time} reservieren`),
  requestAt: (time: string, c: ReaderClock) => pick(c.lang, `Request ${time}`, `${time} anfragen`),
  /** Maintenance never blocks a booking; this only says the resource may not be usable (the web's wording). */
  maintenanceFrom: (from: string, until: string | null, c: ReaderClock) =>
    until === null
      ? pick(
          c.lang,
          `Maintenance from ${from}, no known end. The resource may not be usable then.`,
          `Wartung ab ${from}, Ende unbekannt. Die Ressource ist dann möglicherweise nicht nutzbar.`,
        )
      : pick(
          c.lang,
          `Maintenance from ${from} until about ${until}. The resource may not be usable then.`,
          `Wartung ab ${from} bis ca. ${until}. Die Ressource ist dann möglicherweise nicht nutzbar.`,
        ),
  back: text('Back', 'Zurück'),
  /** The review asks, like the other questions before a step ("Cancel this booking?"). */
  reviewReserveTitle: text('Reserve this time?', 'Diese Zeit reservieren?'),
  reviewRequestTitle: text('Request this time?', 'Diese Zeit anfragen?'),
  reviewSaveTitle: text('Save this new time?', 'Diese neue Zeit speichern?'),
  reviewRequestNewTitle: text('Request this new time?', 'Diese neue Zeit anfragen?'),
  tryShorter: text('Try a shorter time.', 'Versuchen Sie eine kürzere Dauer.'),

  today: text('Today', 'Heute'),
  start: text('Start', 'Beginn'),
  duration: text('Duration', 'Dauer'),
  cancelEntry: text('Cancel', 'Abbrechen'),
  saveNewTime: text('Save new time', 'Neue Zeit speichern'),
  changeTitle: text('Change booking', 'Buchung ändern'),
  changeEndTitle: text('Change end time', 'Ende ändern'),
  nothingFreeOnDay: (duration: string, c: ReaderClock) =>
    pick(c.lang, `Nothing free on this day for ${duration}.`, `An diesem Tag ist für ${duration} nichts frei.`),
  requestNewTime: text('Request new time', 'Neue Zeit anfragen'),
  /** The web's wording (`booking.approvalNeeded`, `change.approvalNeeded`, `change.stillWaits`). */
  bookingNeedsApproval: text(
    'A manager has to approve this booking before it becomes valid.',
    'Eine verwaltende Person muss diese Buchung genehmigen, bevor sie gültig wird.',
  ),
  newTimeNeedsApproval: (range: string, c: ReaderClock) =>
    pick(
      c.lang,
      `A manager has to approve the new time. Until then you keep ${range}.`,
      `Eine verwaltende Person muss die neue Zeit genehmigen. Bis dahin behalten Sie ${range}.`,
    ),
  stillWaits: text(
    'This booking is still waiting for approval, also with the new time.',
    'Diese Buchung wartet noch auf Genehmigung, auch mit der neuen Zeit.',
  ),
  onlyShorter: text(
    'You are not allowed to book here any more. You can only shorten this booking.',
    'Sie dürfen hier nicht mehr buchen. Sie können diese Buchung nur noch verkürzen.',
  ),
  justTaken: (time: string, next: string | null, c: ReaderClock) =>
    next === null
      ? pick(
          c.lang,
          `${time} was just taken. Nothing else is free.`,
          `${time} wurde gerade vergeben. Sonst ist nichts frei.`,
        )
      : pick(
          c.lang,
          `${time} was just taken. Nearest free time: ${next}.`,
          `${time} wurde gerade vergeben. Nächste freie Zeit: ${next}.`,
        ),
  notPossible: (time: string, next: string | null, c: ReaderClock) =>
    next === null
      ? pick(c.lang, `${time} is no longer possible.`, `${time} ist nicht mehr möglich.`)
      : pick(
          c.lang,
          `${time} is no longer possible. Nearest free time: ${next}.`,
          `${time} ist nicht mehr möglich. Nächste freie Zeit: ${next}.`,
        ),
  durationLimits: (min: string, max: string, c: ReaderClock) =>
    pick(
      c.lang,
      `The rules changed: a booking here lasts ${min} to ${max}.`,
      `Die Regeln wurden geändert: Eine Buchung dauert hier ${min} bis ${max}.`,
    ),
  endTaken: (latest: string | null, c: ReaderClock) =>
    latest === null
      ? pick(c.lang, 'This end is not possible.', 'Dieses Ende ist nicht möglich.')
      : pick(c.lang, `Somebody else has the time after ${latest}.`, `Ab ${latest} ist schon vergeben.`),

  legendFree: text('Free', 'Frei'),
  legendReserved: text('Reserved', 'Reserviert'),
  legendMaintenance: text('Maintenance', 'Wartung'),
  legendOwn: text('Your booking', 'Ihre Buchung'),
  legendSelected: text('You', 'Sie'),
  legendNewTime: text('New', 'Neu'),
  legendPrevious: text('Current', 'Bisher'),

  pickDay: (duration: string, c: ReaderClock) =>
    pick(c.lang, `Pick a day for ${duration}`, `Tag für ${duration} wählen`),
  mostlyFree: text('Mostly free', 'Meist frei'),
  someLeft: text('Some left', 'Wenig frei'),
  unavailable: text('Grey: unavailable', 'Grau: nicht buchbar'),
  weekdays: (c: ReaderClock): string[] =>
    c.lang === 'de' ? ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'] : ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'],
  pickMonth: text('Pick a month', 'Monat wählen'),
  bookableUntil: (day: string, c: ReaderClock) => pick(c.lang, `You can book until ${day}`, `Buchbar bis ${day}`),

  /** What the booking is for. Never the bare name: the host keeps words like "Maintenance" for the machine's state. */
  bookedPlace: (name: string, door: boolean, c: ReaderClock) =>
    `${door ? pick(c.lang, 'Door', 'Tür') : pick(c.lang, 'Machine', 'Maschine')}: ${name}`,

  bookingTitle: text('Your booking', 'Ihre Buchung'),
  changeTime: text('Change time', 'Zeit ändern'),
  changeEnd: text('Change end time', 'Ende ändern'),
  cancelBooking: text('Cancel booking', 'Buchung stornieren'),
  endNow: text('End now and free the rest', 'Jetzt beenden und Rest freigeben'),
  withdraw: text('Withdraw change', 'Änderung zurückziehen'),
  requestedTime: (range: string, c: ReaderClock) =>
    pick(c.lang, `New time waiting for approval: ${range}`, `Neue Zeit wartet auf Genehmigung: ${range}`),
  checkInFrom: (from: string, until: string, c: ReaderClock) =>
    pick(
      c.lang,
      `Check in from ${from} to ${until} by starting the machine.`,
      `Einchecken von ${from} bis ${until} Uhr: einfach die Maschine starten.`,
    ),
  checkedInAt: (time: string, c: ReaderClock) =>
    pick(c.lang, `You checked in at ${time}.`, `Sie haben um ${time} Uhr eingecheckt.`),
  managerDecides: text(
    'A manager decides. You get a message as soon as they have.',
    'Eine verwaltende Person entscheidet. Sie erhalten dann eine Nachricht.',
  ),

  cancelTitle: text('Cancel this booking?', 'Diese Buchung stornieren?'),
  cancelBody: text(
    "The time becomes free for everyone right away. This can't be undone.",
    'Die Zeit wird sofort für alle frei. Das lässt sich nicht rückgängig machen.',
  ),
  keepBooking: text('Keep booking', 'Buchung behalten'),
  confirmCancel: text('Cancel booking', 'Buchung stornieren'),
  endTitle: text('End this booking now?', 'Diese Buchung jetzt beenden?'),
  endBody: text(
    "The rest of the time becomes free for everyone. This can't be undone.",
    'Die restliche Zeit wird für alle frei. Das lässt sich nicht rückgängig machen.',
  ),
  confirmEnd: text('End now', 'Jetzt beenden'),
  withdrawTitle: text('Withdraw the change?', 'Änderung zurückziehen?'),
  withdrawBody: (range: string, c: ReaderClock) =>
    pick(
      c.lang,
      `The requested time becomes free. Your booking stays ${range}.`,
      `Die angefragte Zeit wird frei. Ihre Buchung bleibt ${range}.`,
    ),
  keepRequest: text('Keep request', 'Anfrage behalten'),

  reserved: text('Reserved for you', 'Für Sie reserviert'),
  newTimeSaved: text('New time saved', 'Neue Zeit gespeichert'),
  cancelled: text('Booking cancelled', 'Buchung storniert'),
  ended: text('Booking ended', 'Buchung beendet'),
  oldTimeStays: (range: string, c: ReaderClock) =>
    pick(
      c.lang,
      `A manager decides. Until then you keep ${range}.`,
      `Eine verwaltende Person entscheidet. Bis dahin behalten Sie ${range}.`,
    ),
  startBy: (time: string, c: ReaderClock) =>
    pick(
      c.lang,
      `Start the machine by ${time} to check in, or the booking is released.`,
      `Starten Sie die Maschine bis ${time} Uhr, sonst wird die Buchung wieder freigegeben.`,
    ),
  change: text('Change', 'Ändern'),
  done: text('Done', 'Fertig'),

  limitTitle: (count: number, c: ReaderClock) =>
    count === 1
      ? pick(c.lang, 'You already have 1 booking', 'Sie haben schon 1 Buchung')
      : pick(c.lang, `You already have ${count} bookings`, `Sie haben schon ${count} Buchungen`),
  limitBody: (door: boolean, c: ReaderClock) =>
    door
      ? pick(
          c.lang,
          'That is the most for this door. Cancel one to make room, or change one.',
          'Mehr sind für diese Tür nicht möglich. Stornieren oder ändern Sie eine davon.',
        )
      : pick(
          c.lang,
          'That is the most for this machine. Cancel one to make room, or change one.',
          'Mehr sind für diese Maschine nicht möglich. Stornieren oder ändern Sie eine davon.',
        ),
  more: text('More bookings', 'Weitere Buchungen'),
  noBookings: text('You have no bookings here.', 'Sie haben hier keine Buchungen.'),

  disabled: text('Reservations are switched off here.', 'Reservierungen sind hier ausgeschaltet.'),
  notAllowed: text('You are not allowed to book here.', 'Sie dürfen hier nicht reservieren.'),
  changedMeanwhile: text(
    'Your booking changed in the meantime. Please look at it again.',
    'Ihre Buchung hat sich inzwischen geändert. Bitte sehen Sie sie sich noch einmal an.',
  ),
};
