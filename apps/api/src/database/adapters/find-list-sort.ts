// The TypeORM find() order of a list's whitelisted sort, with the id as a tie-breaker and empty values last
// FEATURE: server-paged tables sort across all rows
import type { ListSort } from '@attraccess/application-models';
import type { FindOptionsOrder, ObjectLiteral } from 'typeorm';

/** An entity property that can be NULL; it gets `NULLS LAST` in both directions, so empty values always sort last. */
export interface NullableListSortProperty<TProperty extends string> {
  readonly property: TProperty;
  readonly nullable: true;
}

/**
 * Maps each sortable field to an entity property. Only these fixed properties reach the query; the request only
 * picks one by key. Returns undefined without a sort, so the caller keeps its default order.
 *
 * Declare a nullable property as `{ property, nullable: true }`. A plain property is NOT NULL and gets no
 * `NULLS LAST`, so PostgreSQL can still walk a btree index backwards for a descending sort.
 *
 * Not for free text: `find()` cannot order by a collation. Use `applyListSort` for that.
 */
export function findListSortOrder<TEntity extends ObjectLiteral, TField extends string>(
  sort: ListSort<TField>,
  properties: Readonly<Record<TField, (keyof TEntity & string) | NullableListSortProperty<keyof TEntity & string>>>,
  idProperty: keyof TEntity & string = 'id',
): FindOptionsOrder<TEntity> | undefined {
  if (!sort.sortBy || !Object.prototype.hasOwnProperty.call(properties, sort.sortBy)) return undefined;
  const direction = sort.sortDirection === 'desc' ? 'DESC' : 'ASC';
  const entry = properties[sort.sortBy];
  const property = typeof entry === 'string' ? entry : entry.property;
  const order: Record<string, unknown> = {
    [property]: typeof entry === 'string' ? direction : { direction, nulls: 'LAST' },
  };
  if (property !== idProperty) order[idProperty] = direction;
  return order as FindOptionsOrder<TEntity>;
}
