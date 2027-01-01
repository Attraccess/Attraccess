import { useCallback, useRef } from 'react';
import { TableRowActions, useTranslations } from '@attraccess/plugins-frontend-ui';
import { HistoryIcon, ShieldCheckIcon, ShieldOffIcon } from 'lucide-react';
import { useAuth } from '../../../../../hooks/useAuth';
import { IntroductionCommentField } from '../../../../resources/PeopleManagement/IntroductionCommentField';
import type { IntroductionTargetRef } from './accessModel';
import { useUserIntroductionMutations } from './useUserIntroductionMutations';
import en from './en.json';
import de from './de.json';

interface IntroductionMenuProps {
  userId: number;
  target: IntroductionTargetRef;
  /** The user's current state for this introduction, which decides between revoking and granting again. */
  introduction: { isGranted: boolean; isRetrainingDue: boolean };
  onOpenHistory: (target: IntroductionTargetRef) => void;
}

/** The ⋮ menu of an introduction that exists or existed: history, and revoking or granting again. */
export function IntroductionMenu(props: Readonly<IntroductionMenuProps>) {
  const { userId, target, introduction, onOpenHistory } = props;
  const { t } = useTranslations({ en, de });
  const canManage = useAuth().hasPermission('resources.access.manage');
  const { grant, revoke } = useUserIntroductionMutations(userId);
  const commentRef = useRef('');
  const setComment = useCallback((comment: string) => {
    commentRef.current = comment;
  }, []);
  const { type, id, name } = target;
  const message = (key: string) => <IntroductionCommentField message={t(key, { name })} onCommentChange={setComment} />;
  // A revoked introduction is granted anew, a due one is renewed.
  const again = introduction.isGranted ? 'renew' : 'grant';

  return (
    <TableRowActions
      itemName={name}
      data-cy={`user-introduction-menu-${type}-${id}`}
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
          label: t(`actions.${again}`),
          icon: ShieldCheckIcon,
          isHidden: !canManage || (introduction.isGranted && !introduction.isRetrainingDue),
          onPress: () => grant(target, commentRef.current),
          confirm: {
            title: t(`confirm.${again}.title`),
            message: message(`confirm.${again}.${type}`),
            status: 'info',
            confirmLabel: t(`confirm.${again}.label`),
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
          onPress: () => revoke(target, commentRef.current),
          confirm: {
            title: t('confirm.revoke.title'),
            message: message(`confirm.revoke.${type}`),
            confirmDataCy: 'user-introduction-revoke-confirm',
          },
          'data-cy': `user-introduction-revoke-${type}-${id}`,
        },
      ]}
    />
  );
}
