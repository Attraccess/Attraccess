/**
 * Copies `text`. Browsers offer the clipboard API only on https and localhost, and an installation that is being set
 * up is often opened over plain http: there the older copy command does it. Throws when neither works.
 */
export async function copyText(text: string): Promise<void> {
  if (navigator.clipboard) return navigator.clipboard.writeText(text);
  const field = document.createElement('textarea');
  field.value = text;
  field.style.position = 'fixed';
  field.style.opacity = '0';
  const focused = document.activeElement;
  document.body.append(field);
  try {
    field.focus();
    field.select();
    if (!document.execCommand('copy')) throw new Error('The browser did not copy the text');
  } finally {
    field.remove();
    if (focused instanceof HTMLElement) focused.focus();
  }
}
