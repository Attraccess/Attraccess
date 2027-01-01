import { useCallback, useRef } from 'react';
import { ConfirmableButton, type ButtonProps, useTranslations } from '@attraccess/plugins-frontend-ui';
import { IntroductionCommentField } from '../../../../resources/PeopleManagement/IntroductionCommentField';
import type { IntroductionTargetRef } from './accessModel';
import { useUserIntroductionMutations } from './useUserIntroductionMutations';
import en from './en.json';
import de from './de.json';

interface IntroductionButtonProps {
  userId: number;
  action: 'grant' | 'renew';
  target: IntroductionTargetRef;
  label: string;
  variant?: ButtonProps['variant'];
  'data-cy'?: string;
}

/** Grants or renews one introduction, after a confirmation with an optional comment. */
export function IntroductionButton(props: Readonly<IntroductionButtonProps>) {
  const { userId, action, target, label, variant = 'ghost' } = props;
  const { t } = useTranslations({ en, de });
  const { grant } = useUserIntroductionMutations(userId);
  // The confirm dialog keeps a snapshot of its content, so the comment is read from a ref when confirmed.
  const commentRef = useRef('');
  const setComment = useCallback((comment: string) => {
    commentRef.current = comment;
  }, []);

  return (
    <ConfirmableButton
      label={label}
      status="info"
      buttonProps={{
        variant,
        size: 'sm',
        className: variant === 'ghost' ? 'shrink-0 text-accent' : 'shrink-0',
        'aria-label': `${label}: ${target.name}`,
      }}
      confirm={{
        title: t(`confirm.${action}.title`),
        message: (
          <IntroductionCommentField
            message={t(`confirm.${action}.${target.type}`, { name: target.name })}
            onCommentChange={setComment}
          />
        ),
        confirmLabel: t(`confirm.${action}.label`),
        confirmDataCy: 'user-introduction-grant-confirm',
      }}
      onConfirm={() => grant(target, commentRef.current)}
      data-cy={props['data-cy']}
    />
  );
}
