/** Whether a text holds every word that was typed, in any order: "pla matte" finds "Bambu PLA Matte @BBL A1M". */
export function matches(text: string, typed: string): boolean {
  const inText = text.toLocaleLowerCase();
  return typed
    .toLocaleLowerCase()
    .split(/\s+/)
    .every((word) => inText.includes(word));
}
