import { ResourceIntroducer, ResourceIntroduction, UserSummaryDto } from '@attraccess/react-query-client';

export type AddMode = 'introducer' | 'introduction' | 'maintainer';
export type FilterMode = 'all' | 'introducers' | 'maintainers' | 'introduced';

export type PeopleTarget = { type: 'resource'; id: number } | { type: 'group'; id: number };

export interface PersonRow {
  user: UserSummaryDto;
  isIntroducer: boolean;
  isMaintainer: boolean;
  introducers: ResourceIntroducer[];
  introduction: ResourceIntroduction | null;
  hasValidIntroduction: boolean;
  hasValidDirectIntroduction: boolean;
  inheritedIntroductions: ResourceIntroduction[];
  introductionLastEventAt: string | null;
  activityAt: string;
}

export interface PeopleManagementProps {
  target: PeopleTarget;
  canManageIntroducers: boolean;
  canManageIntroductions: boolean;
  hideHeader?: boolean;
}
