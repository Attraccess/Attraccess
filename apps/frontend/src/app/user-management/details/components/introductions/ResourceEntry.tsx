import { Link } from 'react-router-dom';
import { CheckIcon, TriangleAlertIcon, XIcon } from 'lucide-react';
import { cn } from '@heroui/react';
import { useDateTimeFormatter, useTranslations } from '@attraccess/plugins-frontend-ui';
import type { AccessGroupDto, AccessResourceDto } from '@attraccess/react-query-client';
import { useAuth } from '../../../../../hooks/useAuth';
import { introducedSince, isIntroduced, renewTarget, revokedSince, type IntroductionTargetRef } from './accessModel';
import { IntroductionButton } from './IntroductionButton';
import { IntroductionMenu } from './IntroductionMenu';
import en from './en.json';
import de from './de.json';

interface ResourceEntryProps {
  userId: number;
  resource: AccessResourceDto;
  /** The groups the viewer may see, to name the one a renewal goes to. */
  groups: AccessGroupDto[];
  /** Why the user may use it, in place of the plain date. */
  reason?: string;
  /** The resource's groups, named where it is not shown under one of them. */
  groupNames?: string;
  onOpenHistory: (target: IntroductionTargetRef) => void;
}

/** One resource of an opened group, or one search result: what holds for the user, and what may be done about it. */
export function ResourceEntry(props: Readonly<ResourceEntryProps>) {
  const { userId, resource, groups, reason, groupNames, onOpenHistory } = props;
  const { t } = useTranslations({ en, de });
  const formatDate = useDateTimeFormatter({ showTime: false });
  const canManage = useAuth().hasPermission('resources.access.manage');
  const introduced = isIntroduced(resource);
  const since = introducedSince(resource);
  const target: IntroductionTargetRef = { type: 'resource', id: resource.id, name: resource.name };
  const revokedOn = revokedSince(resource);
  const renewal = canManage && resource.isRetrainingDue ? renewTarget(resource, groups) : null;

  let icon = <XIcon className="size-4 shrink-0 text-muted" aria-hidden="true" />;
  if (resource.isRetrainingDue) {
    icon = <TriangleAlertIcon className="size-4 shrink-0 text-warning" aria-hidden="true" />;
  } else if (introduced) {
    icon = <CheckIcon className="size-4 shrink-0 text-success" aria-hidden="true" />;
  }

  const notes: string[] = [];
  if (reason) {
    notes.push(reason);
  } else {
    if (resource.isRetrainingDue) notes.push(t('resource.retrainingDue'));
    if (resource.isIntroducer) notes.push(t('resource.introducer'));
    else if (resource.isMaintainer) notes.push(t('resource.maintainer'));
    if (revokedOn) notes.push(t('resource.revokedOn', { date: formatDate(revokedOn) }));
  }
  if (canManage && resource.isRetrainingDue && !renewal) notes.push(t('resource.renewHiddenGroup'));

  return (
    <li
      className="flex min-h-10 flex-wrap items-center gap-x-2 gap-y-1"
      data-access-row
      data-cy={`user-access-resource-${resource.id}`}
    >
      {icon}
      <span className="sr-only">{t(introduced ? 'resource.introduced' : 'resource.notIntroduced')}</span>
      {/* With little room the date and the actions go below, so the name stays readable. */}
      <div className="min-w-0 flex-1 basis-40">
        <Link
          to={`/resources/${resource.id}`}
          className={cn('wrap-anywhere hover:underline', !introduced && 'text-muted')}
        >
          {resource.name}
        </Link>
        {groupNames ? <span className="ml-2 text-sm text-muted wrap-anywhere">{groupNames}</span> : null}
        {notes.map((note) => (
          <p key={note} className={cn('text-sm', resource.isRetrainingDue ? 'text-foreground' : 'text-muted')}>
            {note}
          </p>
        ))}
      </div>
      <div className="ml-auto flex shrink-0 items-center gap-2">
        {since && !reason ? <span className="text-sm text-muted">{formatDate(since)}</span> : null}
        {renewal ? (
          <IntroductionButton
            userId={userId}
            action="renew"
            target={renewal}
            label={t('row.renew')}
            data-cy={`user-access-renew-resource-${resource.id}`}
          />
        ) : null}
        {canManage && !introduced ? (
          <IntroductionButton
            userId={userId}
            action="grant"
            target={target}
            label={t('row.grant')}
            data-cy={`user-access-grant-resource-${resource.id}`}
          />
        ) : null}
        {resource.introduction ? (
          <IntroductionMenu
            userId={userId}
            target={target}
            introduction={resource.introduction}
            onOpenHistory={onOpenHistory}
          />
        ) : null}
        {/* The menu's room, so the dates line up in rows without one. */}
        {!resource.introduction && since && !reason ? <span className="w-9 md:w-8" aria-hidden="true" /> : null}
      </div>
    </li>
  );
}
