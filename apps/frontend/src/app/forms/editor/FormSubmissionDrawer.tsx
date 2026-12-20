import { Fragment, useEffect, useRef } from 'react';
import { Button, DrawerBody, DrawerFooter, DrawerHeader, DrawerHeading } from '@heroui/react';
import { AttraccessUser, DateTimeDisplay, StandardDrawer, useTranslations } from '@attraccess/plugins-frontend-ui';
import type { FormSubmissionListItemDto } from '@attraccess/react-query-client';
import { answersOf } from './answersOf';
import en from '../en.json';
import de from '../de.json';

// minmax(0, …) lets a column shrink below its content, so a long word wraps inside the drawer instead of widening it.
const DETAILS_CLASS_NAME = 'grid grid-cols-[minmax(0,auto)_minmax(0,1fr)] gap-x-4 text-sm [overflow-wrap:anywhere]';

interface FormSubmissionDrawerProps {
  /** The submission shown; the drawer is closed without one. */
  submission: FormSubmissionListItemDto | null;
  onClose: () => void;
  onPrevious: () => void;
  onNext: () => void;
  canPrevious: boolean;
  canNext: boolean;
  /** A page is loading for a step: the step buttons keep focus but do nothing. */
  isBusy: boolean;
}

/** One submission of a form beside the list: who did what on which resource, and every answer. */
export function FormSubmissionDrawer({
  submission,
  onClose,
  onPrevious,
  onNext,
  canPrevious,
  canNext,
  isBusy,
}: Readonly<FormSubmissionDrawerProps>) {
  const { t } = useTranslations({ en, de });
  const answers = submission ? answersOf(submission, t) : [];
  const previousRef = useRef<HTMLButtonElement>(null);
  const nextRef = useRef<HTMLButtonElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  // A step button that turns disabled while it has focus (the very first or last submission) drops focus to the page,
  // and Esc then no longer closes the drawer: move it to the other step button, or to Close.
  useEffect(() => {
    if (!submission || isBusy || (document.activeElement && document.activeElement !== document.body)) return;
    const target = [nextRef, previousRef].find((ref) => ref.current && !ref.current.disabled) ?? closeRef;
    target.current?.focus();
  }, [submission, isBusy, canPrevious, canNext]);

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
            <dl className={`${DETAILS_CLASS_NAME} gap-y-1`}>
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
                <dl className={`${DETAILS_CLASS_NAME} gap-y-2`}>
                  {answers.map((answer) => (
                    <Fragment key={answer.fieldId}>
                      <dt className="text-muted">{answer.label}</dt>
                      <dd className="whitespace-pre-wrap">{answer.value || '–'}</dd>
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
                ref={previousRef}
                isPending={isBusy}
                isDisabled={!isBusy && !canPrevious}
                onPress={onPrevious}
                data-cy="form-submission-previous"
              >
                {t('submissions.previous')}
              </Button>
              <Button
                variant="secondary"
                ref={nextRef}
                isPending={isBusy}
                isDisabled={!isBusy && !canNext}
                onPress={onNext}
                data-cy="form-submission-next"
              >
                {t('submissions.next')}
              </Button>
            </div>
            <Button variant="ghost" ref={closeRef} onPress={onClose} data-cy="form-submission-close">
              {t('submissions.close')}
            </Button>
          </DrawerFooter>
        </>
      )}
    </StandardDrawer>
  );
}
