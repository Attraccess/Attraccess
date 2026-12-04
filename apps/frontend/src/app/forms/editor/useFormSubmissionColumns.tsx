// Columns of a form's submissions; date and action sort on the server, answers expand per row
// FEATURE: form submissions sort across all pages
import { Fragment, type ReactNode } from 'react';
import {
  AttraccessUser,
  Button,
  DateTimeDisplay,
  type DataTableColumn,
  type TFunction,
  useTranslations,
} from '@attraccess/plugins-frontend-ui';
import { FormFieldType, FormSubmissionListItemDto, FormSubmissionSortField } from '@attraccess/react-query-client';
import { FormImageAnswer } from '../images/FormImageAnswer';
import en from '../en.json';
import de from '../de.json';

/** Column ids the submissions API sorts by (`FormSubmissionSortField`). */
export const FORM_SUBMISSIONS_TABLE_SORT_COLUMNS: readonly `${FormSubmissionSortField}`[] = ['createdAt', 'action'];

type Answer = { value?: unknown; fieldDefinition?: { name?: string; position?: number; type?: FormFieldType } };

/** One stored answer as text, or as thumbnails for photos; a yes/no answer reads as in the usage history. */
function answerText(answer: Answer | undefined, t: TFunction): ReactNode {
  if (answer?.value === undefined || answer?.value === null) return '';
  if (answer.fieldDefinition?.type === FormFieldType.IMAGE)
    return <FormImageAnswer value={answer.value} fieldName={answer.fieldDefinition.name} />;
  if (answer.fieldDefinition?.type === FormFieldType.BOOLEAN) {
    return String(answer.value) === 'true' ? t('submissions.yes') : t('submissions.no');
  }
  return String(answer.value);
}

/** The answers of a submission as they were given, with the field labels of that moment. */
function answersOf(submission: FormSubmissionListItemDto, t: TFunction) {
  return Object.entries(submission.data as Record<string, Answer>)
    .map(([fieldId, answer]) => ({
      fieldId,
      label: answer?.fieldDefinition?.name ?? `#${fieldId}`,
      position: answer?.fieldDefinition?.position ?? Number.MAX_SAFE_INTEGER,
      value: answerText(answer, t),
    }))
    .sort((a, b) => a.position - b.position);
}

interface FormSubmissionColumnsOptions {
  expanded: ReadonlySet<number>;
  onToggle: (submissionId: number) => void;
}

export function useFormSubmissionColumns({
  expanded,
  onToggle,
}: FormSubmissionColumnsOptions): DataTableColumn<FormSubmissionListItemDto>[] {
  const { t } = useTranslations({ en, de });
  return [
    {
      id: 'createdAt',
      header: t('submissions.columns.date'),
      isRowHeader: true,
      sortable: true,
      cell: (submission) => <DateTimeDisplay date={submission.createdAt} />,
    },
    {
      id: 'user',
      header: t('submissions.columns.user'),
      cell: (submission) => (submission.user ? <AttraccessUser user={submission.user} /> : t('submissions.unknown')),
    },
    {
      id: 'resource',
      header: t('submissions.columns.resource'),
      cell: (submission) => submission.resource?.name ?? t('submissions.unknown'),
    },
    {
      id: 'action',
      header: t('submissions.columns.action'),
      sortable: true,
      cell: (submission) => t(`submissions.actions.${submission.action}`),
    },
    {
      id: 'answers',
      header: t('submissions.columns.answers'),
      cell: (submission) => {
        const answers = answersOf(submission, t);
        const isOpen = expanded.has(submission.id);
        return (
          <div className="flex flex-col items-start gap-2">
            <Button
              size="sm"
              variant="ghost"
              onPress={() => onToggle(submission.id)}
              data-cy={`form-submission-toggle-${submission.id}`}
            >
              {isOpen ? t('submissions.hideAnswers') : t('submissions.showAnswers')}
            </Button>
            {isOpen &&
              (answers.length === 0 ? (
                <span className="text-sm text-muted">{t('submissions.noAnswers')}</span>
              ) : (
                <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
                  {answers.map((answer) => (
                    <Fragment key={answer.fieldId}>
                      <dt className="text-muted">{answer.label}</dt>
                      <dd>{answer.value || '–'}</dd>
                    </Fragment>
                  ))}
                </dl>
              ))}
          </div>
        );
      },
    },
  ];
}
