import { formatCredits } from '@attraccess/shared';

/** A meter's price per unit as the reader shows it. */
export function formatMeterRate(
  creditsPerUnit: number,
  configuration: { minorUnit: number; currency: string },
): string {
  return `${formatCredits(creditsPerUnit, configuration.minorUnit, {
    locale: 'de-DE',
    minimumFractionDigits: configuration.minorUnit,
  })} ${configuration.currency}`;
}
