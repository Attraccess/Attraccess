// The PostgreSQL collation server-sorted text columns are ordered with, created by a migration
// FEATURE: server-paged tables sort across all rows
/** ICU, ignores case and accents, so `Ärger` sorts next to `a` whatever the database's default collation is. */
export const LIST_SORT_COLLATION = 'list_sort_ci_ai';
