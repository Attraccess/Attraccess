/**
 * A typed money amount in minor units, or null when the text is not one. Comma and point both separate decimals, in
 * every language; thousands separators and more decimals than the currency has are refused, so no text is ever read as
 * a different amount than it shows. parseCredits reads "1.000" as 1 and knows no sign: it is for prices.
 */
export function parseAmount(text: string, minorUnit: number): number | null {
  const match = /^(-?)(\d*)(?:[.,](\d*))?$/.exec(text.trim());
  if (!match) return null;
  const [, sign, whole, decimals = ''] = match;
  if ((!whole && !decimals) || decimals.length > minorUnit) return null;
  const minor = Number(whole + decimals.padEnd(minorUnit, '0'));
  if (!Number.isSafeInteger(minor)) return null;
  return sign && minor ? -minor : minor;
}
