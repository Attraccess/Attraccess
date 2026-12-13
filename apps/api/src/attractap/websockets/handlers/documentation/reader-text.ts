import { makeStringLVGLReady } from '../../websocket-lvgl';

/** Characters people use in machine manuals that the reader's Latin-1 fonts lack, in plain ones. */
const READABLE: Record<string, string> = {
  '→': '->',
  '⇒': '=>',
  '←': '<-',
  '↔': '<->',
  '↑': '^',
  '≤': '<=',
  '≥': '>=',
  '≈': '~',
  '≠': '!=',
  '−': '-',
  '∅': 'Ø',
  '⌀': 'Ø',
  Ω: 'Ohm',
  μ: 'µ',
  π: 'pi',
  '€': 'EUR',
  '✓': '+',
  '✔': '+',
  '✗': 'x',
  '✘': 'x',
  '☐': '[ ]',
  '☑': '[x]',
  '☒': '[x]',
  '▪': '-',
  '●': '-',
  '○': '-',
  '■': '-',
};

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  copy: '(c)',
  reg: '®',
  deg: '°',
  micro: 'µ',
  plusmn: '±',
  times: '×',
  ndash: '-',
  mdash: '-',
  hellip: '...',
  euro: '€',
  auml: 'ä',
  ouml: 'ö',
  uuml: 'ü',
  Auml: 'Ä',
  Ouml: 'Ö',
  Uuml: 'Ü',
  szlig: 'ß',
};

/** Markdown text keeps HTML entities; the reader shows plain characters. Unknown ones stay as written. */
export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]{2,8});/gi, (whole, name: string) => {
    if (!name.startsWith('#')) return ENTITIES[name] ?? whole;
    const code = /^#x/i.test(name) ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
  });
}

/**
 * Text for the reader's fonts (Latin-1): known symbols get a readable replacement, everything else without a glyph
 * (emoji, other scripts' signs) is dropped, so no empty boxes or question marks appear.
 */
export function readerText(text: string): string {
  const readable = Array.from(text.normalize('NFC'), (character) => READABLE[character] ?? character);
  return readable
    .filter((character) => character === '?' || makeStringLVGLReady(character) !== '?')
    .map((character) => makeStringLVGLReady(character))
    .join('')
    .replace(/[\t\u00a0]/g, ' ')
    .replace(/\u00ad/g, '');
}
