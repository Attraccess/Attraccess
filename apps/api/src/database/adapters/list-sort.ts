// Applies a list's whitelisted sort to a TypeORM query, with the id as a tie-breaker and empty values last
// FEATURE: server-paged tables sort across all rows
import type { ListSort } from '@attraccess/application-models';
import type { ObjectLiteral, SelectQueryBuilder } from 'typeorm';

/** A sort expression that can be NULL; it gets `NULLS LAST` in both directions, so empty values always sort last. */
export interface NullableListSortColumn {
  readonly expression: string;
  readonly nullable: true;
}

/**
 * Maps each sortable field to a SQL expression of the query (a column like `user.email`, or an alias selected
 * with `addSelect`). Only these fixed expressions ever reach the SQL; the request only picks one by key.
 *
 * Declare an expression that can be NULL as `{ expression, nullable: true }`. A plain string is NOT NULL and gets no
 * `NULLS LAST`, so PostgreSQL can still walk a btree index backwards for a descending sort.
 */
export type ListSortColumns<TField extends string> = Readonly<Record<TField, string | NullableListSortColumn>>;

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
  const column = columns[sort.sortBy];
  const expression = typeof column === 'string' ? column : column.expression;
  if (typeof column === 'string') builder.orderBy(expression, direction);
  else builder.orderBy(expression, direction, 'NULLS LAST');
  if (expression !== idColumn) builder.addOrderBy(idColumn, direction);
  return true;
}
