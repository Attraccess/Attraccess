// Previous/next pagination below a data table with an "x–y of z" summary
// FEATURE: paged tables page the same way
import { Pagination } from '@heroui/react';
import { useTranslations } from '../../i18n';
import en from './en.json';
import de from './de.json';

interface DataTablePaginationProps {
  page: number;
  pageSize: number;
  totalItems: number;
  onPageChange: (page: number) => void;
  'data-cy'?: string;
}

export function pageCount(totalItems: number, pageSize: number) {
  return Math.max(1, Math.ceil(totalItems / pageSize));
}

/** Renders nothing while everything fits on one page. */
export function DataTablePagination(props: Readonly<DataTablePaginationProps>) {
  const { page, pageSize, totalItems, onPageChange } = props;
  const { t } = useTranslations({ en, de });
  const pages = pageCount(totalItems, pageSize);
  if (pages <= 1 && page <= 1) return null;
  const from = Math.min(totalItems, (page - 1) * pageSize + 1);
  const to = Math.min(totalItems, page * pageSize);

  return (
    <Pagination size="sm" aria-label={t('pagination.label')} data-cy={props['data-cy']}>
      <Pagination.Summary>{t('pagination.summary', { from, to, total: totalItems })}</Pagination.Summary>
      <Pagination.Content>
        <Pagination.Item>
          <Pagination.Previous isDisabled={page <= 1} onPress={() => onPageChange(page - 1)}>
            <Pagination.PreviousIcon />
            {t('pagination.previous')}
          </Pagination.Previous>
        </Pagination.Item>
        <Pagination.Item>
          <span className="px-3 text-sm">{t('pagination.page', { page, pages })}</span>
        </Pagination.Item>
        <Pagination.Item>
          <Pagination.Next isDisabled={page >= pages} onPress={() => onPageChange(page + 1)}>
            {t('pagination.next')}
            <Pagination.NextIcon />
          </Pagination.Next>
        </Pagination.Item>
      </Pagination.Content>
    </Pagination>
  );
}
