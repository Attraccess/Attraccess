import { Fragment, useEffect, useRef } from 'react';
import { cn, DrawerBody, DrawerCloseTrigger, DrawerFooter, DrawerHeader, DrawerHeading } from '@heroui/react';
import {
  AttraccessUser,
  Button,
  DateTimeDisplay,
  StandardDrawer,
  useTranslations,
} from '@attraccess/plugins-frontend-ui';
import type { FormSubmissionListItemDto } from '@attraccess/react-query-client';
import { answersOf } from './answersOf';
import { FocusAfterClose } from '../../../components/FocusAfterClose';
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
  /** Rows are loading: the step buttons do nothing (useSubmissionNavigation). */
  isBusy: boolean;
  /** The step that waits for its page: its button shows it and keeps focus. */
  pendingStep: 'previous' | 'next' | null;
  /** Where focus goes on close when the row that opened the drawer is gone (another page): the given submission's row. */
  returnFocusTo: (submissionId: number) => HTMLElement | null | undefined;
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
  pendingStep,
  returnFocusTo,
}: Readonly<FormSubmissionDrawerProps>) {
  const { t } = useTranslations({ en, de });
  const lastShown = useRef<FormSubmissionListItemDto | null>(null);
  if (submission) lastShown.current = submission;
  // While the drawer slides out after closing, it keeps showing the last submission instead of an empty panel.
  const shown = submission ?? lastShown.current;
  const answers = shown ? answersOf(shown, t) : [];
  const previousRef = useRef<HTMLButtonElement>(null);
  const nextRef = useRef<HTMLButtonElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  // A step button that turns disabled while it has focus (the very first or last submission) drops focus to the page,
  // and Esc then no longer closes the drawer: move it to the other step button, or to Close. The effect may run before
  // the browser moves focus away, so a disabled button with focus counts as lost focus too. When both steps are disabled
  // (rows load without a step of their own, or history back left the submission's page), Close takes the focus.
  useEffect(() => {
    if (!submission || pendingStep !== null) return;
    const active = document.activeElement;
    const lost = !active || active === document.body || (active instanceof HTMLButtonElement && active.disabled);
    if (!lost) return;
    const target = [nextRef, previousRef].find((ref) => ref.current && !ref.current.disabled) ?? closeRef;
    target.current?.focus();
  }, [submission, isBusy, pendingStep, canPrevious, canNext]);

  return (
    <StandardDrawer
      isOpen={submission !== null}
      onOpenChange={(open) => !open && onClose()}
      contentProps={{ placement: 'right' }}
      dialogProps={{
        // StandardDrawer's md:max-w-2xl still caps it; HeroUI's own side-drawer width is a component style.
        className: 'w-[36rem] max-w-full',
        // Spread: object literals do not accept data attributes as plain keys.
        ...{ 'data-cy': 'form-submission-drawer' },
      }}
    >
      <FocusAfterClose target={() => (lastShown.current === null ? null : returnFocusTo(lastShown.current.id))} />
      {shown && (
        <>
          <DrawerCloseTrigger aria-label={t('submissions.close')} />
          <DrawerHeader>
            <DrawerHeading>
              <DateTimeDisplay date={shown.createdAt} />
            </DrawerHeading>
          </DrawerHeader>
          <DrawerBody className="flex flex-col gap-6">
            <dl className={cn(DETAILS_CLASS_NAME, 'gap-y-1')}>
              <dt className="text-muted">{t('submissions.columns.user')}</dt>
              <dd>{shown.user ? <AttraccessUser user={shown.user} /> : t('submissions.unknown')}</dd>
              <dt className="text-muted">{t('submissions.columns.resource')}</dt>
              <dd>{shown.resource?.name ?? t('submissions.unknown')}</dd>
              <dt className="text-muted">{t('submissions.columns.action')}</dt>
              <dd>{t(`submissions.actions.${shown.action}`)}</dd>
            </dl>
            <section className="flex flex-col gap-2">
              <h3 className="text-sm font-semibold">{t('submissions.answersHeading')}</h3>
              {answers.length === 0 ? (
                <span className="text-sm text-muted">{t('submissions.noAnswers')}</span>
              ) : (
                <dl className={cn(DETAILS_CLASS_NAME, 'gap-y-2')}>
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
          <DrawerFooter className="flex flex-wrap justify-between gap-2">
            <div className="flex gap-2">
              <Button
                variant="secondary"
                ref={previousRef}
                isPending={pendingStep === 'previous'}
                isDisabled={pendingStep === 'next' || (isBusy ? pendingStep === null : !canPrevious)}
                onPress={onPrevious}
                data-cy="form-submission-previous"
              >
                {t('submissions.previous')}
              </Button>
              <Button
                variant="secondary"
                ref={nextRef}
                isPending={pendingStep === 'next'}
                isDisabled={pendingStep === 'previous' || (isBusy ? pendingStep === null : !canNext)}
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
