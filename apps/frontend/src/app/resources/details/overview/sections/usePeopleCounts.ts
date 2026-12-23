import { ResourceIntroducerType } from '@attraccess/react-query-client';
import { useResourceIntroducerNames } from '../../../../../hooks/useResourceIntroducerNames';
import { usePeopleRows } from '../../../PeopleManagement/usePeopleRows';

/** How many people are introduced, and who introduces. Shared by the People summary and body. */
export function usePeopleCounts(resourceId: number) {
  const { rows, isLoading } = usePeopleRows({ target: { type: 'resource', id: resourceId } });
  const { data: names } = useResourceIntroducerNames(resourceId);

  return {
    isLoading,
    introduced: rows.filter((row) => row.hasValidIntroduction).length,
    introducers: (names ?? []).filter((person) => person.role === ResourceIntroducerType.INTRODUCER),
  };
}
