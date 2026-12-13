import type { DraftConnection } from './draft';

const UMLAUTS: Readonly<Record<string, string>> = { ä: 'ae', ö: 'oe', ü: 'ue', ß: 'ss' };
const LONGEST = 60;

function unique(wanted: string, taken: readonly string[]): string {
  if (!taken.includes(wanted)) return wanted;
  let count = 2;
  while (taken.includes(`${wanted}_${count}`)) count += 1;
  return `${wanted}_${count}`;
}

/** The key a name gets: `Tür offen` becomes `tuer_offen`. Unlike the name it must never change once flows use it. */
export function keyFromName(name: string, taken: readonly string[], fallback: string): string {
  const text = name
    .toLowerCase()
    .replace(/[äöüß]/g, (letter) => UMLAUTS[letter])
    .normalize('NFD')
    .replace(/[^a-z0-9]+/g, (other) => (/^[̀-ͯ]+$/.test(other) ? '' : '_'))
    .replace(/^[^a-z]+/, '')
    .slice(0, LONGEST)
    .replace(/_+$/, '');
  return unique(text || fallback, taken);
}

/** Connections are only named inside the definition, so nobody has to choose their ID. */
export const newConnectionId = (kind: DraftConnection['kind'], connections: readonly DraftConnection[]): string =>
  unique(
    kind,
    connections.map(({ id }) => id),
  );
