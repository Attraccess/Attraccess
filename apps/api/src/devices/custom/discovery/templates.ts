// Which Home Assistant templates mean exactly the same in Attraccess. Everything else is not taken over.

const PLACE = /^\{\{\s*value(_json((?:\.[A-Za-z_]\w*|\[\d+\]|\['[^'"\]]*'\]|\["[^'"\]]*"\])+))?\s*\}\}$/;
const VALUE = /\{\{\s*value\s*\}\}/g;

/** The place a value template reads; '' for the whole text, null for a template that does more. */
export function placeOfTemplate(template: unknown): string | null {
  if (template === undefined || template === null || template === '') return '';
  const match = typeof template === 'string' ? PLACE.exec(template.trim()) : null;
  if (!match) return null;
  return (match[2] ?? '').replace(/^\./, '');
}

/** The message a command template makes; null for a template that does more than putting in the value. */
export function commandMessage(template: unknown, value: string): string | null {
  if (template === undefined || template === null || template === '') return value;
  if (typeof template !== 'string') return null;
  const around = template.replace(VALUE, '');
  if (/\{\{|\{%|\{#/.test(around)) return null;
  return template.trim().replace(VALUE, () => value);
}

/** A configured text as Home Assistant understands it. */
export const haText = (value: unknown): string =>
  typeof value === 'boolean' ? (value ? 'True' : 'False') : typeof value === 'string' ? value : JSON.stringify(value);

/** The text a value at a place in JSON has here, for a text Home Assistant compares it with. */
export const jsonText = (text: string): string => (text === 'True' ? 'true' : text === 'False' ? 'false' : text);
