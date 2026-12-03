// The TypeORM find() order of a list's whitelisted sort, with the id as a tie-breaker and empty values last
// FEATURE: server-paged tables sort across all rows
import type { ListSort } from '@attraccess/application-models';
import type { FindOptionsOrder, ObjectLiteral } from 'typeorm';

/**
 * Maps each sortable field to an entity property. Only these fixed properties reach the query; the request only
 * picks one by key. Returns undefined without a sort, so the caller keeps its default order.
 */
export function findListSortOrder<TEntity extends ObjectLiteral, TField extends string>(
  sort: ListSort<TField>,
  properties: Readonly<Record<TField, keyof TEntity & string>>,
  idProperty: keyof TEntity & string = 'id',
): FindOptionsOrder<TEntity> | undefined {
  if (!sort.sortBy || !Object.prototype.hasOwnProperty.call(properties, sort.sortBy)) return undefined;
  const direction = sort.sortDirection === 'desc' ? 'DESC' : 'ASC';
  const property = properties[sort.sortBy];
  const order: Record<string, unknown> = { [property]: { direction, nulls: 'LAST' } };
  if (property !== idProperty) order[idProperty] = direction;
  return order as FindOptionsOrder<TEntity>;
}
