// Display forms of a flow variable value: the full JSON and an 80-character preview
// FEATURE: flow variables can be listed, edited and deleted
export function fullValue(value: unknown): string {
  try {
    return typeof value === 'string' ? value : JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

export function previewValue(value: unknown): string {
  let s: string;
  try {
    s = typeof value === 'string' ? value : JSON.stringify(value);
  } catch {
    s = String(value);
  }
  if (s == null) return '';
  return s.length > 80 ? s.slice(0, 77) + '…' : s;
}
