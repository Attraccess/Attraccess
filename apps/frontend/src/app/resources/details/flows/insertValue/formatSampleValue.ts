const MAX_LENGTH = 40;

/** A short preview of a value for the picker: texts in quotes, long ones cut, objects as JSON. */
export function formatSampleValue(value: unknown): string {
  let text: string;
  if (typeof value === 'string') text = `"${value}"`;
  else if (value === undefined) text = '';
  else if (typeof value === 'object' && value !== null) text = JSON.stringify(value) ?? '';
  else text = String(value);
  return text.length > MAX_LENGTH ? `${text.slice(0, MAX_LENGTH - 1)}…` : text;
}
