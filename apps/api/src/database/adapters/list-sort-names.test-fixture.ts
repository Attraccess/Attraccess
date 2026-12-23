/**
 * Names for the persistence specs of text sorts, in insert (id) order. `Änna`, `Anna` and `anna` are equal for the list
 * sort, so the id orders them; with an accent- or case-sensitive order `Änna` would not come first.
 */
export const LIST_SORT_NAMES = [
  'Zoe',
  'udo',
  'Übel',
  'Öztürk',
  'Otto',
  'Emil',
  'Élodie',
  'Arzt',
  'Ärger',
  'Änna',
  'Anna',
  'anna',
];

export const LIST_SORT_NAMES_ASCENDING = [
  'Änna',
  'Anna',
  'anna',
  'Ärger',
  'Arzt',
  'Élodie',
  'Emil',
  'Otto',
  'Öztürk',
  'Übel',
  'udo',
  'Zoe',
];

/** Reads every page, two rows each, so that the three equal names cross a page boundary in both directions. */
export async function readSortedPages<T>(
  readPage: (paging: { page: number; limit: number }) => Promise<T[]>,
): Promise<T[]> {
  const rows: T[] = [];
  for (let page = 1; page <= 20; page++) {
    const next = await readPage({ page, limit: 2 });
    if (next.length === 0) return rows;
    rows.push(...next);
  }
  throw new Error('The list never ended');
}
