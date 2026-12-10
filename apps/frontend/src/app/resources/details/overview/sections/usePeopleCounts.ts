import { ResourceIntroducerType, useResourceIntroducersGetNames } from '@attraccess/react-query-client';
import { usePeopleRows } from '../../../PeopleManagement/usePeopleRows';

/** How many people are introduced, and who introduces. Shared by the People summary and body. */
export function usePeopleCounts(resourceId: number) {
  const { rows, isLoading } = usePeopleRows({ target: { type: 'resource', id: resourceId } });
  const { data: names } = useResourceIntroducersGetNames({ path: { resourceId } });

  return {
    isLoading,
    introduced: rows.filter((row) => row.hasValidIntroduction).length,
    introducers: (names ?? []).filter((person) => person.role === ResourceIntroducerType.INTRODUCER),
  };
}
