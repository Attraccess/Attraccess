/**
 * Moves the focus, and with it the page, to the first field a refused save marked: it may be below the fold or in a
 * section that only opens now. Waits for that render.
 */
export function focusFirstInvalid(form: HTMLFormElement | null): void {
  setTimeout(() => form?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
}
