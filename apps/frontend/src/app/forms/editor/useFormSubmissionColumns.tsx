// Columns of a form's submissions; date and action sort on the server
// FEATURE: form submissions sort across all pages
import {
  AttraccessUser,
  DateTimeDisplay,
  type ServerDataTableColumn,
  useTranslations,
} from '@attraccess/plugins-frontend-ui';
import { FormSubmissionListItemDto, FormSubmissionSortField } from '@attraccess/react-query-client';
import en from '../en.json';
import de from '../de.json';

export function useFormSubmissionColumns(): ServerDataTableColumn<
  FormSubmissionListItemDto,
  `${FormSubmissionSortField}`
>[] {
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
      // Not interactive: its direct-message popover would swallow the click that opens the row. The drawer offers it.
      cell: (submission) =>
        submission.user ? <AttraccessUser user={submission.user} interactive={false} /> : t('submissions.unknown'),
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
  ];
}
