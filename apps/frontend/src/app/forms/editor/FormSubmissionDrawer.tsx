import { Fragment } from 'react';
import { Button, DrawerBody, DrawerFooter, DrawerHeader, DrawerHeading } from '@heroui/react';
import { AttraccessUser, DateTimeDisplay, StandardDrawer, useTranslations } from '@attraccess/plugins-frontend-ui';
import type { FormSubmissionListItemDto } from '@attraccess/react-query-client';
import { answersOf } from './answersOf';
import en from '../en.json';
import de from '../de.json';

interface FormSubmissionDrawerProps {
  /** The submission shown; the drawer is closed without one. */
  submission: FormSubmissionListItemDto | null;
  onClose: () => void;
  onPrevious: () => void;
  onNext: () => void;
  canPrevious: boolean;
  canNext: boolean;
}

/** One submission of a form beside the list: who did what on which resource, and every answer. */
export function FormSubmissionDrawer({
  submission,
  onClose,
  onPrevious,
  onNext,
  canPrevious,
  canNext,
}: Readonly<FormSubmissionDrawerProps>) {
  const { t } = useTranslations({ en, de });
  const answers = submission ? answersOf(submission, t) : [];

  return (
    <StandardDrawer
      isOpen={submission !== null}
      onOpenChange={(open) => !open && onClose()}
      contentProps={{ placement: 'right' }}
      dialogProps={{ 'data-cy': 'form-submission-drawer' } as never}
    >
      {submission && (
        <>
          <DrawerHeader>
            <DrawerHeading>
              <DateTimeDisplay date={submission.createdAt} />
            </DrawerHeading>
          </DrawerHeader>
          <DrawerBody className="flex flex-col gap-6">
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
              <dt className="text-muted">{t('submissions.columns.user')}</dt>
              <dd>{submission.user ? <AttraccessUser user={submission.user} /> : t('submissions.unknown')}</dd>
              <dt className="text-muted">{t('submissions.columns.resource')}</dt>
              <dd>{submission.resource?.name ?? t('submissions.unknown')}</dd>
              <dt className="text-muted">{t('submissions.columns.action')}</dt>
              <dd>{t(`submissions.actions.${submission.action}`)}</dd>
            </dl>
            <section className="flex flex-col gap-2">
              <h3 className="text-sm font-semibold">{t('submissions.answersHeading')}</h3>
              {answers.length === 0 ? (
                <span className="text-sm text-muted">{t('submissions.noAnswers')}</span>
              ) : (
                <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
                  {answers.map((answer) => (
                    <Fragment key={answer.fieldId}>
                      <dt className="text-muted">{answer.label}</dt>
                      <dd>{answer.value || '–'}</dd>
                    </Fragment>
                  ))}
                </dl>
              )}
            </section>
          </DrawerBody>
          <DrawerFooter className="flex justify-between gap-2">
            <div className="flex gap-2">
              <Button
                variant="secondary"
                isDisabled={!canPrevious}
                onPress={onPrevious}
                data-cy="form-submission-previous"
              >
                {t('submissions.previous')}
              </Button>
              <Button variant="secondary" isDisabled={!canNext} onPress={onNext} data-cy="form-submission-next">
                {t('submissions.next')}
              </Button>
            </div>
            <Button variant="ghost" onPress={onClose} data-cy="form-submission-close">
              {t('submissions.close')}
            </Button>
          </DrawerFooter>
        </>
      )}
    </StandardDrawer>
  );
}
