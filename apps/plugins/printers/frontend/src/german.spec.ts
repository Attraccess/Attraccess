// The German texts address the person as "Sie", as the rest of the product does.
import { expect, it } from 'vitest';
import de from './de.json';

const INFORMAL =
  /(?<!\p{L})(du|dich|dir|dein(e|em|en|er|es)?|hast|bist|kannst|darfst|musst|brauchst|willst)(?!\p{L})/iu;
/** An order to one "du": the verb without its ending at the start of a sentence. */
const ORDER =
  /(^|[.!?:] )(Lade|Öffne|Richte|Wähle|Prüfe|Gib|Starte|Tippe|Ziehe|Verschiebe|Verkleinere|Füge|Lege|Schalte|Versuche|Entferne|Stelle|Klicke)(?!\p{L})/u;
/** One spelling of the participle: "gesliced", "geslicte", "geslicten". */
const PARTICIPLE = /geslice(?!d(?!\p{L}))/iu;

const texts = (value: object, path = ''): [string, string][] =>
  Object.entries(value).flatMap(([key, item]) =>
    typeof item === 'string' ? [[`${path}${key}`, item]] : texts(item as object, `${path}${key}.`),
  );

it('says "Sie" everywhere', () => {
  expect(texts(de).filter(([, text]) => INFORMAL.test(text) || ORDER.test(text))).toEqual([]);
});

it('spells the participle of "slicen" one way', () => {
  expect(texts(de).filter(([, text]) => PARTICIPLE.test(text))).toEqual([]);
});
