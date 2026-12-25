/**
 * A typed money amount in minor units, or null when the text is not one. Comma and point both separate decimals, in
 * every language; thousands separators and more decimals than the currency has are refused, so no text is ever read as
 * a different amount than it shows.
 */
export function parseAmount(text: string, minorUnit: number): number | null {
  const match = /^(-?)(\d*)(?:[.,](\d*))?$/.exec(text.trim());
  if (!match) return null;
  const [, sign, whole, decimals = ''] = match;
  if ((!whole && !decimals) || decimals.length > minorUnit) return null;
  const minor = Number(whole + decimals.padEnd(minorUnit, '0'));
  return sign && minor ? -minor : minor;
}
