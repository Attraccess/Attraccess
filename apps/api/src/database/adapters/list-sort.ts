// Applies a list's whitelisted sort to a TypeORM query, with the id as a tie-breaker and empty values last
// FEATURE: server-paged tables sort across all rows
import type { ListSort } from '@attraccess/application-models';
import type { ObjectLiteral, SelectQueryBuilder } from 'typeorm';
import { LIST_SORT_COLLATION } from '../list-sort-collation';

/**
 * A sort expression that needs more than its direction. `text` orders it case- and accent-insensitively
 * (`LIST_SORT_COLLATION`); `nullable` adds `NULLS LAST` in both directions, so empty values always sort last.
 */
export interface ListSortColumn {
  readonly expression: string;
  readonly text?: true;
  readonly nullable?: true;
}

/**
 * Maps each sortable field to a SQL expression of the query (a column like `user.email`, or an alias selected
 * with `addSelect`). Only these fixed expressions ever reach the SQL; the request only picks one by key.
 *
 * Declare free text as `{ expression, text: true }`, with the column or SQL itself as the expression, not an alias: the
 * collation is applied here. Declare an expression that can be NULL with `nullable: true`. A plain string is NOT NULL
 * and gets no `NULLS LAST`, so PostgreSQL can still walk a btree index backwards for a descending sort.
 */
export type ListSortColumns<TField extends string> = Readonly<Record<TField, string | ListSortColumn>>;

// TypeORM's skip/take over joins orders a DISTINCT sub-select, which only knows selected aliases, not `COLLATE`.
const TEXT_SORT_ALIAS = 'list_sort_text';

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
  const { expression, text, nullable } =
    typeof column === 'string' ? ({ expression: column } as ListSortColumn) : column;
  if (text) builder.addSelect(`${expression} COLLATE "${LIST_SORT_COLLATION}"`, TEXT_SORT_ALIAS);
  const orderBy = text ? TEXT_SORT_ALIAS : expression;
  if (nullable) builder.orderBy(orderBy, direction, 'NULLS LAST');
  else builder.orderBy(orderBy, direction);
  if (expression !== idColumn) builder.addOrderBy(idColumn, direction);
  return true;
}
