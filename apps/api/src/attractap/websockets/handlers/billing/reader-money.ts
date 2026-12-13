import { formatCredits } from '@attraccess/shared';

export interface ReaderCurrency {
  currency: string;
  minorUnit: number;
}

/** An amount of minor units as the reader shows it: "12,50 EUR". The reader itself computes and formats no money. */
export function formatReaderMoney(credits: number, { currency, minorUnit }: ReaderCurrency): string {
  return `${formatCredits(credits, minorUnit, { locale: 'de-DE', minimumFractionDigits: minorUnit })} ${currency}`;
}

/** A meter value ("2.4") with the decimal separator of the amounts beside it. */
export function formatReaderQuantity(value: string): string {
  return value.replace('.', ',');
}

/** Cuts a name to what a row of the reader's tables has room for; the ellipsis says that something is missing. */
export function readerRowName(name: string, maxLength = 40): string {
  const trimmed = name.trim();
  return trimmed.length <= maxLength ? trimmed : `${trimmed.slice(0, maxLength - 3).trimEnd()}...`;
}
