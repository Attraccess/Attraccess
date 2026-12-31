import { useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { isId, MAX_SESSION_HOURS, readIds, writeIds } from './filterParams';

/** The selection and filters in the URL. Without `canSeeOthers`, people in the URL are ignored. */
export function useStatisticsFilters(canSeeOthers: boolean) {
  const [searchParams, setSearchParams] = useSearchParams();

  return useMemo(() => {
    const users = canSeeOthers ? readIds(searchParams.getAll('users').join()) : readIds(null);
    const resources = readIds(searchParams.getAll('resources').join());
    const groupParam = searchParams.get('group');
    const maxHours = MAX_SESSION_HOURS.find((hours) => hours === searchParams.get('maxHours'));
    const update = (change: (params: URLSearchParams) => URLSearchParams) => setSearchParams(change, { replace: true });
    const setParam = (name: string, value: string | undefined) =>
      update((params) => {
        const next = new URLSearchParams(params);
        if (value === undefined) next.delete(name);
        else next.set(name, value);
        return next;
      });

    return {
      searchParams,
      userIds: users.ids,
      resourceIds: resources.ids,
      groupId: groupParam !== null && isId(groupParam) ? Number(groupParam) : undefined,
      maxHours,
      /** The URL names a filter that cannot be read, so no figures may be shown. */
      isInvalid: !users.isValid || !resources.isValid || (groupParam !== null && !isId(groupParam)),
      setUserIds: (ids: number[]) => update((params) => writeIds(params, 'users', ids)),
      setResourceIds: (ids: number[]) => update((params) => writeIds(params, 'resources', ids)),
      /** Also narrows the resources to those the new group has. */
      setGroup: (groupId: number | undefined, keptResourceIds: number[]) =>
        update((params) => {
          const next = writeIds(params, 'resources', keptResourceIds);
          if (groupId === undefined) next.delete('group');
          else next.set('group', String(groupId));
          return next;
        }),
      setMaxHours: (hours: string | undefined) => setParam('maxHours', hours),
      removeInvalid: () =>
        update((params) => {
          const next = new URLSearchParams(params);
          if (!users.isValid) next.delete('users');
          if (!resources.isValid) next.delete('resources');
          if (groupParam !== null && !isId(groupParam)) next.delete('group');
          return next;
        }),
      /** Keeps the other filters when `clearParams` are removed. */
      clearParams: (...names: string[]) =>
        update((params) => {
          const next = new URLSearchParams(params);
          names.forEach((name) => next.delete(name));
          return next;
        }),
    };
  }, [canSeeOthers, searchParams, setSearchParams]);
}
