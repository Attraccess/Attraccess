// The filters of the statistics page and their form in the URL

/** How many people or resources the API accepts in one selection. */
export const MAX_SELECTION = 100;

export const MAX_SESSION_HOURS = ['24', '48', '72'];

/** The largest id the API accepts. */
const MAX_ID = 2_147_483_647;

export const isId = (value: string) => /^[1-9]\d*$/.test(value) && Number(value) <= MAX_ID;

/**
 * A comma separated list of ids; repeated params are joined the same way. A list that cannot be read in full is invalid: leaving out the bad part would show
 * figures that are broader than the link asks for.
 */
export function readIds(value: string | null): { ids: number[]; isValid: boolean } {
  if (!value) return { ids: [], isValid: true };
  const parts = value.split(',');
  if (!parts.every(isId)) return { ids: [], isValid: false };
  const ids = [...new Set(parts.map(Number))];
  return ids.length > MAX_SELECTION ? { ids: [], isValid: false } : { ids, isValid: true };
}

export function writeIds(params: URLSearchParams, name: 'users' | 'resources', ids: number[]): URLSearchParams {
  const next = new URLSearchParams(params);
  if (ids.length === 0) next.delete(name);
  else next.set(name, ids.join(','));
  return next;
}

/** The tables' own URL params (`members.q`, `resources.page`, ...), which belong to the rows shown before. */
const TABLE_PARAM = /^(hidden-)?(members|resources|helpers)\./;

/** Searches of people that must not show while names are hidden. */
export const PEOPLE_TABLE_SEARCH_PARAMS = ['members.q', 'members.page', 'helpers.q', 'helpers.page'];

/** The statistics page with one person or resource selected, keeping the other filters. */
export function selectionHref(params: URLSearchParams, name: 'users' | 'resources', id: number): string {
  const next = writeIds(params, name, [id]);
  [...next.keys()].filter((key) => TABLE_PARAM.test(key)).forEach((key) => next.delete(key));
  return `/statistics?${next}`;
}
