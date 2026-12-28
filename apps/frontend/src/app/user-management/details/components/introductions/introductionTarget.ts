import type { UserIntroductionDto } from '@attraccess/react-query-client';
import type { PeopleTarget } from '../../../../resources/PeopleManagement/types';

/** What an introduction is for: a group when it has one, otherwise a single resource. */
export function introductionTarget({ resource, resourceGroup }: UserIntroductionDto): PeopleTarget & { name: string } {
  if (resourceGroup) return { type: 'group', id: resourceGroup.id, name: resourceGroup.name };
  return { type: 'resource', id: resource?.id ?? 0, name: resource?.name ?? '' };
}
