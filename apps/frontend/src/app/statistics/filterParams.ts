// The filters of the statistics page and their form in the URL

/** How many people or resources the API accepts in one selection. */
export const MAX_SELECTION = 100;

export const MAX_SESSION_HOURS = ['24', '48', '72'];

/** The largest id the API accepts. */
const MAX_ID = 2_147_483_647;

export const isId = (value: string) => /^[1-9]\d*$/.test(value) && Number(value) <= MAX_ID;

/**
 * A comma separated list of ids; repeated params are joined the same way. A list that cannot be read in full is
 * invalid: leaving out the bad part would show figures that are broader than the link asks for.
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

/** What the URL params of each table start with. */
export const TABLE_PREFIX = { members: 'members', helpers: 'helpers', resources: 'resources' } as const;

/** While names are hidden, the tables of people keep their view apart from a search for a name. */
const HIDDEN_NAMES_PREFIX = 'hidden-';

export const peopleTablePrefix = (table: 'members' | 'helpers', hideNames: boolean) =>
  hideNames ? HIDDEN_NAMES_PREFIX + TABLE_PREFIX[table] : TABLE_PREFIX[table];

const TABLE_PARAM = new RegExp(`^(${HIDDEN_NAMES_PREFIX})?(${Object.values(TABLE_PREFIX).join('|')})\\.`);

/** Searches of people that must not show while names are hidden. */
export const PEOPLE_TABLE_SEARCH_PARAMS = [TABLE_PREFIX.members, TABLE_PREFIX.helpers].flatMap((prefix) => [
  `${prefix}.q`,
  `${prefix}.page`,
]);

function withoutParams(params: URLSearchParams, isRemoved: (name: string) => boolean): URLSearchParams {
  const next = new URLSearchParams(params);
  [...next.keys()].filter(isRemoved).forEach((name) => next.delete(name));
  return next;
}

/** Other figures are other rows, so the tables start on their first page again. */
export const withoutTablePages = (params: URLSearchParams) =>
  withoutParams(params, (name) => TABLE_PARAM.test(name) && name.endsWith('.page'));

/** The statistics page with one person or resource selected, keeping the other filters but no view of a table. */
export function selectionHref(params: URLSearchParams, name: 'users' | 'resources', id: number): string {
  return `/statistics?${withoutParams(writeIds(params, name, [id]), (param) => TABLE_PARAM.test(param))}`;
}
