/** An amount in minor units as the text of an amount field: the language's decimal separator, no grouping. */
export function formatAmountInput(minor: number, minorUnit: number, language: string): string {
  const text = (minor / 10 ** minorUnit).toFixed(minorUnit);
  return language.startsWith('de') ? text.replace('.', ',') : text;
}
