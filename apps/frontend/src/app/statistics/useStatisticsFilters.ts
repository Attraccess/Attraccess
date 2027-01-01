import { useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { isId, MAX_SESSION_HOURS, readIds, withoutTablePages, writeIds } from './filterParams';
import { withPeriod } from './viewFilters';

/**
 * The selection and filters in the URL. Without `canSeeOthers`, people in the URL are ignored. A change adds an entry
 * to the browser history, so that Back returns to the figures shown before.
 */
export function useStatisticsFilters(canSeeOthers: boolean) {
  const [searchParams, setSearchParams] = useSearchParams();

  return useMemo(() => {
    const users = canSeeOthers ? readIds(searchParams.getAll('users').join()) : readIds(null);
    const resources = readIds(searchParams.getAll('resources').join());
    const groupParam = searchParams.get('group');
    const maxHours = MAX_SESSION_HOURS.find((hours) => hours === searchParams.get('maxHours'));
    const update = (change: (params: URLSearchParams) => URLSearchParams, replace = false) =>
      setSearchParams((params) => withoutTablePages(change(withPeriod(params))), { replace });
    const without = (params: URLSearchParams, names: string[]) => {
      const next = new URLSearchParams(params);
      names.forEach((name) => next.delete(name));
      return next;
    };
    const invalidParams = [
      ...(users.isValid ? [] : ['users']),
      ...(resources.isValid ? [] : ['resources']),
      ...(groupParam === null || isId(groupParam) ? [] : ['group']),
    ];
    const setParam = (name: string, value: string | undefined) =>
      update((params) => {
        const next = new URLSearchParams(params);
        if (value === undefined) next.delete(name);
        else next.set(name, value);
        return next;
      });

    const hasChosenResources = groupParam !== null || resources.ids.length > 0;

    return {
      searchParams,
      userIds: users.ids,
      resourceIds: resources.ids,
      groupId: groupParam !== null && isId(groupParam) ? Number(groupParam) : undefined,
      maxHours,
      /** Resources or a group are chosen. */
      hasChosenResources,
      /** A resource, group or session length filter is set. */
      isFiltered: hasChosenResources || maxHours !== undefined,
      /** The URL names a filter that cannot be read, so no figures may be shown. */
      isInvalid: invalidParams.length > 0,
      setUserIds: (ids: number[], replace?: boolean) => update((params) => writeIds(params, 'users', ids), replace),
      setResourceIds: (ids: number[], replace?: boolean) =>
        update((params) => writeIds(params, 'resources', ids), replace),
      /** Also narrows the resources to those the new group has. */
      setGroup: (groupId: number | undefined, keptResourceIds: number[]) =>
        update((params) => {
          const next = writeIds(params, 'resources', keptResourceIds);
          if (groupId === undefined) next.delete('group');
          else next.set('group', String(groupId));
          return next;
        }),
      setMaxHours: (hours: string | undefined) => setParam('maxHours', hours),
      removeInvalid: () => setSearchParams((params) => without(withPeriod(params), invalidParams), { replace: true }),
      /** Removes these params from the URL and from the history entry shown. */
      clearParams: (...names: string[]) => setSearchParams((params) => without(params, names), { replace: true }),
    };
  }, [canSeeOthers, searchParams, setSearchParams]);
}
