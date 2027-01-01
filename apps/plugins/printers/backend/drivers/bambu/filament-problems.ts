// What a Bambu printer waits for when a change of filament stops: what to do, and which answers it understands.
import type { FilamentAnswer, FilamentProblem } from '../contract';

/** The lower half of `print_error`; the upper half names the unit, with 0xff for the spool holder. */
const ADVICE: Record<number, FilamentProblem['advice']> = {
  0x8001: {
    en: 'The filament was not cut. Check the cutter on the print head, then try again.',
    de: 'Das Filament wurde nicht abgeschnitten. Prüfen Sie den Schneider am Druckkopf und versuchen Sie es erneut.',
  },
  0x8002: {
    en: 'The cutter is stuck. Pull its lever out, then try again.',
    de: 'Der Schneider klemmt. Ziehen Sie seinen Hebel heraus und versuchen Sie es erneut.',
  },
  0x8003: {
    en: 'The filament is still in the print head. It may have broken off, or the nozzle may be clogged.',
    de: 'Das Filament steckt noch im Druckkopf. Vielleicht ist es abgebrochen oder die Düse ist verstopft.',
  },
  0x8004: {
    en: 'The filament could not be pulled back. Check that the spool turns freely, then try again.',
    de: 'Das Filament ließ sich nicht zurückziehen. Prüfen Sie, ob sich die Spule frei dreht, und versuchen Sie es erneut.',
  },
  0x8005: {
    en: 'The filament does not come out of its slot. Cut its end straight, put it in again, then try again.',
    de: 'Das Filament kommt nicht aus seinem Materialplatz. Schneiden Sie das Ende gerade ab, stecken Sie es wieder ein und versuchen Sie es erneut.',
  },
  0x8006: {
    en: 'The filament does not reach the print head. Check the spool and the tube, then try again.',
    de: 'Das Filament erreicht den Druckkopf nicht. Prüfen Sie Spule und Schlauch und versuchen Sie es erneut.',
  },
  0x8007: {
    en: 'Look at the nozzle. If filament has come out, continue. If not, push the filament forward a little and try again.',
    de: 'Sehen Sie auf die Düse. Ist Filament ausgetreten, machen Sie weiter. Wenn nicht, schieben Sie das Filament etwas nach und versuchen Sie es erneut.',
  },
  0x8010: {
    en: 'The filament or its spool is stuck. Free it, then try again.',
    de: 'Das Filament oder seine Spule klemmt. Lösen Sie es und versuchen Sie es erneut.',
  },
  0x8011: {
    en: 'The filament has run out. Put in a new spool, then try again.',
    de: 'Das Filament ist aufgebraucht. Legen Sie eine neue Spule ein und versuchen Sie es erneut.',
  },
  0x8013: {
    en: 'The old filament could not be flushed out. The nozzle may be clogged.',
    de: 'Das alte Filament ließ sich nicht ausspülen. Vielleicht ist die Düse verstopft.',
  },
};

const PULL_OUT = {
  en: 'Pull the filament out of the print head, then try again.',
  de: 'Ziehen Sie das Filament aus dem Druckkopf und versuchen Sie es erneut.',
};
const PUSH_IN = {
  en: 'Push the filament into the print head as far as it goes, then try again.',
  de: 'Schieben Sie das Filament bis zum Anschlag in den Druckkopf und versuchen Sie es erneut.',
};
/** With the spool holder, somebody does by hand what the changer would do. */
const BY_HAND: Record<number, FilamentProblem['advice']> = {
  0x8003: PULL_OUT,
  0xc003: PULL_OUT,
  0xc008: PULL_OUT,
  0x8006: PUSH_IN,
  0xc006: PUSH_IN,
  0xc009: PUSH_IN,
  0xc00a: ADVICE[0x8007],
};

/** "Has filament come out?": the only question that "done" answers. After any other, the printer would hang. */
const QUESTIONS = [0x8007, 0xc00a];

export function adviceFor(error: number): FilamentProblem['advice'] {
  const message = error & 0xffff;
  const byHand = ((error >>> 16) & 0xff) === 0xff ? BY_HAND[message] : undefined;
  return byHand ?? ADVICE[message];
}

/** While a print is paused, only the print itself can be cancelled. */
export const answersTo = (error: number, paused: boolean): FilamentAnswer[] => [
  'retry',
  ...(QUESTIONS.includes(error & 0xffff) ? (['done'] as const) : []),
  ...(paused ? [] : (['abort'] as const)),
];
