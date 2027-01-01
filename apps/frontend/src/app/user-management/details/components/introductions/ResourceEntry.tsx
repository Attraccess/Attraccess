import { Link } from 'react-router-dom';
import { CheckIcon, TriangleAlertIcon, XIcon } from 'lucide-react';
import { cn } from '@heroui/react';
import { useDateTimeFormatter, useTranslations } from '@attraccess/plugins-frontend-ui';
import type { AccessGroupDto, AccessResourceDto } from '@attraccess/react-query-client';
import { useAuth } from '../../../../../hooks/useAuth';
import { introducedSince, isIntroduced, renewTarget, type IntroductionTargetRef } from './accessModel';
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
  onOpenHistory: (target: IntroductionTargetRef) => void;
}

/** One resource of an opened group, or one search result: what holds for the user, and what may be done about it. */
export function ResourceEntry(props: Readonly<ResourceEntryProps>) {
  const { userId, resource, groups, reason, onOpenHistory } = props;
  const { t } = useTranslations({ en, de });
  const formatDate = useDateTimeFormatter({ showTime: false });
  const canManage = useAuth().hasPermission('resources.access.manage');
  const introduced = isIntroduced(resource);
  const since = introducedSince(resource);
  const target: IntroductionTargetRef = { type: 'resource', id: resource.id, name: resource.name };
  const revokedOn = !introduced && resource.introduction ? resource.introduction.changedAt : null;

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

  return (
    <li className="flex min-h-10 items-center gap-2" data-cy={`user-access-resource-${resource.id}`}>
      {icon}
      <span className="sr-only">{t(introduced ? 'resource.introduced' : 'resource.notIntroduced')}</span>
      <div className="min-w-0 flex-1">
        <Link
          to={`/resources/${resource.id}`}
          className={cn('wrap-anywhere hover:underline', !introduced && 'text-muted')}
        >
          {resource.name}
        </Link>
        {notes.map((note) => (
          <p key={note} className={cn('text-sm text-muted', resource.isRetrainingDue && 'text-warning')}>
            {note}
          </p>
        ))}
      </div>
      {since && !reason ? <span className="shrink-0 text-sm text-muted">{formatDate(since)}</span> : null}
      {canManage && resource.isRetrainingDue ? (
        <IntroductionButton
          userId={userId}
          action="renew"
          target={renewTarget(resource, groups)}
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
    </li>
  );
}
