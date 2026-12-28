import { useCallback, useRef } from 'react';
import type { UserIntroductionDto } from '@attraccess/react-query-client';
import { TableRowActions, useTranslations } from '@attraccess/plugins-frontend-ui';
import { HistoryIcon, ShieldCheckIcon, ShieldOffIcon } from 'lucide-react';
import { IntroductionCommentField } from '../../../../resources/PeopleManagement/IntroductionCommentField';
import type { PeopleTarget } from '../../../../resources/PeopleManagement/types';
import { introductionTarget } from './introductionTarget';
import en from './en.json';
import de from './de.json';

interface UserIntroductionRowActionsProps {
  introduction: UserIntroductionDto;
  canManage: boolean;
  onOpenHistory: (target: PeopleTarget) => void;
  onGrant: (target: PeopleTarget, comment: string) => Promise<void>;
  onRevoke: (target: PeopleTarget, comment: string) => Promise<void>;
}

/** Row menu of the introductions table: history, and revoking or granting again. */
export function UserIntroductionRowActions(props: Readonly<UserIntroductionRowActionsProps>) {
  const { introduction, canManage, onOpenHistory, onGrant, onRevoke } = props;
  const { t } = useTranslations({ en, de });
  // The confirm dialog keeps a snapshot of its content, so the comment is read from a ref when confirmed.
  const commentRef = useRef('');
  const setComment = useCallback((comment: string) => {
    commentRef.current = comment;
  }, []);
  const target = introductionTarget(introduction);
  const { type, id, name } = target;

  return (
    <TableRowActions
      itemName={name}
      actions={[
        {
          key: 'history',
          label: t('actions.history'),
          icon: HistoryIcon,
          onPress: () => onOpenHistory(target),
          'data-cy': `user-introduction-history-${type}-${id}`,
        },
        {
          key: 'grant',
          label: t('actions.grant'),
          icon: ShieldCheckIcon,
          isHidden: !canManage || (introduction.isGranted && !introduction.isRetrainingDue),
          onPress: () => onGrant(target, commentRef.current),
          confirm: {
            title: t('confirm.grant.title'),
            message: (
              <IntroductionCommentField message={t('confirm.grant.message', { name })} onCommentChange={setComment} />
            ),
            status: 'info',
            confirmDataCy: 'user-introduction-grant-confirm',
          },
          'data-cy': `user-introduction-grant-${type}-${id}`,
        },
        {
          key: 'revoke',
          label: t('actions.revoke'),
          icon: ShieldOffIcon,
          tone: 'danger',
          isHidden: !canManage || !introduction.isGranted,
          onPress: () => onRevoke(target, commentRef.current),
          confirm: {
            title: t('confirm.revoke.title'),
            message: (
              <IntroductionCommentField message={t(`confirm.revoke.${type}`, { name })} onCommentChange={setComment} />
            ),
            confirmDataCy: 'user-introduction-revoke-confirm',
          },
          'data-cy': `user-introduction-revoke-${type}-${id}`,
        },
      ]}
    />
  );
}
