import { useDateTimeFormatter, useTranslations } from '@attraccess/plugins-frontend-ui';
import type { AccessGroupDto, AccessResourceDto } from '@attraccess/react-query-client';
import type { IntroductionTargetRef, ResourceExplanation } from './accessModel';
import { ResourceEntry } from './ResourceEntry';
import en from './en.json';
import de from './de.json';

interface SearchResultProps {
  userId: number;
  resource: AccessResourceDto;
  groups: AccessGroupDto[];
  explanation: ResourceExplanation;
  onOpenHistory: (target: IntroductionTargetRef) => void;
}

/** One found resource, with why the user may or may not use it. */
export function SearchResult({ explanation, ...entry }: Readonly<SearchResultProps>) {
  const { t } = useTranslations({ en, de });
  const formatDate = useDateTimeFormatter({ showTime: false });
  const { reason, isRetrainingDue, isBlocked } = explanation;

  const parts: string[] = [];
  if (reason.kind === 'introducer' || reason.kind === 'maintainer' || reason.kind === 'none') {
    parts.push(t(`reason.${reason.kind}`));
  } else if (reason.kind === 'group') {
    const key = reason.group ? 'reason.group' : 'reason.hiddenGroup';
    parts.push(t(key, { group: reason.group?.name, date: formatDate(reason.since) }));
  } else {
    parts.push(t(`reason.${reason.kind}`, { date: formatDate(reason.since) }));
  }
  if (isRetrainingDue) parts.push(t(isBlocked ? 'reason.dueBlocked' : 'reason.dueNotBlocked'));

  const { groups, resource } = entry;
  const groupNames = groups.filter((group) => resource.groupIds.includes(group.id)).map((group) => group.name);

  return <ResourceEntry {...entry} reason={parts.join(' ')} groupNames={groupNames.join(', ') || t('ungrouped')} />;
}
