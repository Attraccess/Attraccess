// Applies a list's whitelisted sort to a TypeORM query, with the id as a tie-breaker and empty values last
// FEATURE: server-paged tables sort across all rows
import type { ListSort } from '@attraccess/application-models';
import type { ObjectLiteral, SelectQueryBuilder } from 'typeorm';

/**
 * Maps each sortable field to a SQL expression of the query (a column like `user.email`, or an alias selected
 * with `addSelect`). Only these fixed expressions ever reach the SQL; the request only picks one by key.
 */
export type ListSortColumns<TField extends string> = Readonly<Record<TField, string>>;

/**
 * Orders `builder` by `sort` when it names a field, then by `idColumn` in the same direction, and returns true.
 * Returns false and leaves the builder alone without a sort, so the caller applies its default order.
 */
export function applyListSort<TEntity extends ObjectLiteral, TField extends string>(
  builder: SelectQueryBuilder<TEntity>,
  sort: ListSort<TField>,
  columns: ListSortColumns<TField>,
  idColumn: string,
): boolean {
  if (!sort.sortBy || !Object.prototype.hasOwnProperty.call(columns, sort.sortBy)) return false;
  const direction = sort.sortDirection === 'desc' ? 'DESC' : 'ASC';
  builder.orderBy(columns[sort.sortBy], direction, 'NULLS LAST');
  if (columns[sort.sortBy] !== idColumn) builder.addOrderBy(idColumn, direction);
  return true;
}
