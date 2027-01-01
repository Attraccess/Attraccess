import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Button as DisclosureTrigger, Chip, cn, Disclosure } from '@heroui/react';
import { Button, DataTablePagination, useTranslations } from '@attraccess/plugins-frontend-ui';
import { ChevronRightIcon } from 'lucide-react';
import type { AccessGroupDto } from '@attraccess/react-query-client';
import { useAuth } from '../../../../../hooks/useAuth';
import { useMinWidth } from '../../../../../hooks/useIsDesktop';
import { UNGROUPED_ID, type AccessGroupRow, type GroupStatus, type IntroductionTargetRef } from './accessModel';
import { IntroductionButton } from './IntroductionButton';
import { IntroductionMenu } from './IntroductionMenu';
import { ResourceEntry } from './ResourceEntry';
import en from './en.json';
import de from './de.json';

const RESOURCES_PER_PAGE = 20;

const STATUS_COLOR: Record<GroupStatus, 'warning' | 'success' | 'accent' | 'default'> = {
  retraining: 'warning',
  whole: 'success',
  some: 'accent',
  all: 'accent',
  none: 'default',
};

interface GroupRowProps {
  userId: number;
  row: AccessGroupRow;
  groups: AccessGroupDto[];
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  onOpenHistory: (target: IntroductionTargetRef) => void;
}

/** One group: its state and counts, the action that fits, and its resources when opened. */
export function GroupRow(props: Readonly<GroupRowProps>) {
  const { userId, row, groups, isOpen, onOpenChange, onOpenHistory } = props;
  const { t } = useTranslations({ en, de });
  const canManage = useAuth().hasPermission('resources.access.manage');
  // A phone has no room for the action next to the name: it is at the end of the opened group there.
  const isPhone = !useMinWidth(768);
  const [page, setPage] = useState(1);
  const isUngrouped = row.id === UNGROUPED_ID;
  const name = isUngrouped ? t('ungrouped') : row.name;
  const target: IntroductionTargetRef = { type: 'group', id: row.id, name };
  const total = row.resources.length;
  const lastPage = Math.max(1, Math.ceil(total / RESOURCES_PER_PAGE));
  const shownPage = Math.min(page, lastPage);

  const action = (() => {
    if (row.action === 'show') {
      const label = t(isOpen ? 'row.hide' : 'row.show');
      return isPhone ? null : (
        <Button
          variant="ghost"
          size="sm"
          className="text-accent"
          aria-label={`${label}: ${name}`}
          onPress={() => onOpenChange(!isOpen)}
        >
          {label}
        </Button>
      );
    }
    const menu = row.introduction ? (
      <IntroductionMenu userId={userId} target={target} introduction={row.introduction} onOpenHistory={onOpenHistory} />
    ) : null;
    const grant =
      canManage && row.action !== 'menu' ? (
        <IntroductionButton
          userId={userId}
          action={row.action}
          target={target}
          label={t(row.action === 'renew' ? 'row.renew' : 'row.grantGroup')}
          variant={row.action === 'renew' ? 'secondary' : 'ghost'}
          data-cy={`user-access-${row.action}-group-${row.id}`}
        />
      ) : null;
    return grant || menu ? (
      <>
        {grant}
        {menu}
      </>
    ) : null;
  })();

  return (
    <Disclosure
      isExpanded={isOpen}
      onExpandedChange={onOpenChange}
      className="col-span-full grid grid-cols-subgrid border-b border-separator last:border-b-0"
      data-cy={`user-access-group-${row.id}`}
    >
      <div className="col-span-full grid grid-cols-subgrid items-center py-2">
        <Disclosure.Heading className="min-w-0">
          <DisclosureTrigger
            slot="trigger"
            variant="ghost"
            className="h-auto justify-start px-1 font-normal whitespace-normal flex w-full cursor-pointer items-center gap-3 rounded-md py-2 text-left outline-none focus-visible:ring-2"
          >
            <ChevronRightIcon
              className={cn('size-4 shrink-0 text-muted transition-transform', isOpen && 'rotate-90')}
              aria-hidden="true"
            />
            {/* Narrow: the state goes below the name, for every row alike. */}
            <span
              className={cn(
                'flex min-w-0 flex-1 flex-col items-start gap-1',
                isPhone ? '@xs:flex-row @xs:items-center @xs:gap-3' : '@2xl:flex-row @2xl:items-center @2xl:gap-3',
              )}
            >
              <span className={cn('min-w-0 font-medium wrap-anywhere', isPhone ? '@xs:flex-1' : '@2xl:flex-1')}>
                {name}
              </span>
              <span
                className={cn(
                  'flex flex-wrap items-center gap-x-3 gap-y-1',
                  isPhone ? '@xs:shrink-0 @xs:flex-nowrap' : '@2xl:shrink-0 @2xl:flex-nowrap',
                )}
              >
                <Chip color={STATUS_COLOR[row.status]} variant="soft" size="sm">
                  {t(`status.${row.status}`)}
                </Chip>
                <span
                  className="hidden h-1.5 w-24 overflow-hidden rounded-full bg-default @2xl:block"
                  aria-hidden="true"
                >
                  <span
                    className={cn('block h-full', row.status === 'retraining' ? 'bg-warning' : 'bg-accent')}
                    style={{ width: `${total ? (row.introducedCount / total) * 100 : 0}%` }}
                  />
                </span>
                <span
                  className={cn(
                    'text-sm text-muted',
                    isPhone ? '@xs:min-w-14 @xs:text-right' : '@2xl:min-w-14 @2xl:text-right',
                  )}
                >
                  {t('ofCount', { introduced: row.introducedCount, total })}
                </span>
              </span>
            </span>
          </DisclosureTrigger>
        </Disclosure.Heading>
        {isPhone ? null : <div className="flex items-center justify-end gap-1">{action}</div>}
      </div>
      <Disclosure.Content className="col-span-full">
        {isOpen ? (
          <div className="flex flex-col gap-3 pb-3 pl-7">
            {total === 0 ? <p className="text-sm text-muted">{t('emptyGroup')}</p> : null}
            <ul className="grid grid-cols-1 gap-x-8 gap-y-1 @xl:grid-cols-2">
              {row.resources
                .slice((shownPage - 1) * RESOURCES_PER_PAGE, shownPage * RESOURCES_PER_PAGE)
                .map((entry) => (
                  <ResourceEntry
                    key={entry.id}
                    userId={userId}
                    resource={entry}
                    groups={groups}
                    onOpenHistory={onOpenHistory}
                  />
                ))}
            </ul>
            <DataTablePagination
              page={shownPage}
              pageSize={RESOURCES_PER_PAGE}
              totalItems={total}
              onPageChange={setPage}
            />
            {isUngrouped ? null : (
              <Link to={`/resource-groups/${row.id}`} className="w-fit text-sm text-accent hover:underline">
                {t('openGroup', { name })}
              </Link>
            )}
            {isPhone && action ? <div className="flex items-center justify-end gap-1">{action}</div> : null}
          </div>
        ) : null}
      </Disclosure.Content>
    </Disclosure>
  );
}
