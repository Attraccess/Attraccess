import { HTMLAttributes, useCallback, useState } from 'react';
import { AlertCircle, AwardIcon, ShieldCheckIcon, WrenchIcon } from 'lucide-react';
import { AddPersonDrawer } from './AddPersonDrawer';
import { HistoryModalLoader } from './HistoryModalLoader';
import { PeopleHeader } from './PeopleHeader';
import { PeopleTable } from './PeopleTable';
import { PeopleManagementProps, AddMode } from './types';
import { useOverlayState } from '@heroui/react';
import { User } from '@attraccess/react-query-client';
import type { UserIdentity } from '@attraccess/plugins-frontend-ui';
import { Button, useTranslations } from '@attraccess/plugins-frontend-ui';
import { usePeopleMutations } from './usePeopleMutations';
import { usePeopleRows } from './usePeopleRows';
import en from './en.json';
import de from './de.json';

export function PeopleManagement(
  props: Readonly<PeopleManagementProps & Omit<HTMLAttributes<HTMLElement>, 'children'>>,
) {
  const { target, canManageIntroducers, canManageIntroductions, hideHeader, className, ...rest } = props;
  const { t } = useTranslations({ en, de });

  const [addMode, setAddMode] = useState<AddMode | null>(null);
  const [addComment, setAddComment] = useState('');
  const { isOpen: isAddOpen, open: openAdd, close: closeAdd } = useOverlayState();

  const [historyUserId, setHistoryUserId] = useState<number | null>(null);
  const { isOpen: isHistoryOpen, open: openHistory, close: closeHistory } = useOverlayState();

  const { rows, isLoading, hasError } = usePeopleRows({ target });

  const mutations = usePeopleMutations({ target });

  const handleAddOpen = useCallback(
    (mode: AddMode) => {
      setAddMode(mode);
      setAddComment('');
      openAdd();
    },
    [openAdd],
  );

  const resetAddState = useCallback(() => {
    setAddComment('');
    setAddMode(null);
  }, []);

  const handleAdd = useCallback(
    async (user: UserIdentity) => {
      if (!addMode) return;
      if (addMode === 'introducer') {
        await mutations.grantIntroducer(user.id);
      } else if (addMode === 'maintainer') {
        await mutations.grantMaintainer(user.id);
      } else {
        await mutations.grantIntroduction(user.id, addComment);
      }
    },
    [addMode, addComment, mutations],
  );

  const handleIntroductionChange = useCallback(
    (user: User, action: 'grant' | 'revoke', comment: string) =>
      action === 'grant'
        ? mutations.grantIntroduction(user.id, comment)
        : mutations.revokeIntroduction(user.id, comment),
    [mutations],
  );

  const handleHistoryOpen = useCallback(
    (userId: number) => {
      setHistoryUserId(userId);
      openHistory();
    },
    [openHistory],
  );

  if (hasError) {
    return (
      <section className={className} {...(rest as HTMLAttributes<HTMLElement>)}>
        <div className="flex items-center gap-3 p-2">
          <AlertCircle size={20} className="text-danger" />
          <div>
            <p className="font-medium text-danger">{t('loadError')}</p>
            <p className="text-sm text-foreground-500">{t('loadErrorDescription')}</p>
          </div>
        </div>
      </section>
    );
  }

  const header = (
    <PeopleHeader
      targetType={target.type}
      canManageIntroducers={canManageIntroducers}
      canManageIntroductions={canManageIntroductions}
      onAdd={handleAddOpen}
    />
  );

  const body = (
    <PeopleTable
      target={target}
      rows={rows}
      isLoading={isLoading}
      canManageIntroducers={canManageIntroducers}
      canManageIntroductions={canManageIntroductions}
      pendingIntroducer={mutations.pendingIntroducer}
      pendingIntroductionUserId={mutations.pendingIntroductionUserId}
      isRevokingIntroducer={mutations.isRevokingIntroducer}
      isGrantingIntroduction={mutations.isGrantingIntroduction}
      isRevokingIntroduction={mutations.isRevokingIntroduction}
      onOpenHistory={handleHistoryOpen}
      onChangeIntroduction={handleIntroductionChange}
      onRevokeIntroducer={mutations.revokeIntroducer}
    />
  );

  const modals = (
    <>
      <AddPersonDrawer
        target={target}
        isOpen={isAddOpen}
        mode={addMode}
        comment={addComment}
        isPending={mutations.isMutating}
        onCommentChange={setAddComment}
        onAdd={handleAdd}
        onClose={() => {
          closeAdd();
          resetAddState();
        }}
      />

      {historyUserId !== null && (
        <HistoryModalLoader
          target={target}
          userId={historyUserId}
          isOpen={isHistoryOpen}
          onClose={() => {
            closeHistory();
            setHistoryUserId(null);
          }}
        />
      )}
    </>
  );

  if (hideHeader) {
    const addButtons = (
      <div className="flex flex-wrap gap-2">
        {canManageIntroductions && (
          <Button variant="primary" onPress={() => handleAddOpen('introduction')} data-cy="people-add-introduction">
            <ShieldCheckIcon className="w-4 h-4" />
            {t('addOptions.introduction')}
          </Button>
        )}
        {canManageIntroducers && (
          <>
            <Button variant="primary" onPress={() => handleAddOpen('introducer')} data-cy="people-add-introducer">
              <AwardIcon className="w-4 h-4" />
              {t('addOptions.introducer')}
            </Button>
            <Button variant="primary" onPress={() => handleAddOpen('maintainer')} data-cy="people-add-maintainer">
              <WrenchIcon className="w-4 h-4" />
              {t('addOptions.maintainer')}
            </Button>
          </>
        )}
      </div>
    );

    return (
      <section className={className} {...(rest as HTMLAttributes<HTMLElement>)}>
        <div className="flex justify-end mb-4">{addButtons}</div>
        <div className="flex flex-col gap-4">{body}</div>
        {modals}
      </section>
    );
  }

  return (
    <section className={className} {...(rest as HTMLAttributes<HTMLElement>)}>
      {header}
      <div className="flex flex-col gap-4 mt-4">{body}</div>
      {modals}
    </section>
  );
}
