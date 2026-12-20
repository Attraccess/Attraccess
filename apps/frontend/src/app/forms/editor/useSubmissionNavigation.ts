import { useEffect, useState } from 'react';

interface SubmissionNavigationOptions<T extends { id: number }> {
  /** The rows of the page the table shows now. */
  rows: readonly T[] | undefined;
  /** 1-based page in the URL, and the way to change it as the pager does. */
  page: number;
  setPage: (page: number) => void;
  pageSize: number;
  /** The number of submissions across all pages. */
  total: number;
  /** The shown rows are not those of `page` yet. */
  isLoading: boolean;
}

/** A page change waiting for its rows: the page to land on and which of its rows to open. */
interface PendingStep {
  page: number;
  row: 'first' | 'last';
}

/**
 * The submission open in the drawer and the steps through the table's rows, across its pages. Stepping past the end
 * of a page moves the table to the next or previous page and opens its first or last row once that page has loaded.
 */
export function useSubmissionNavigation<T extends { id: number }>(options: SubmissionNavigationOptions<T>) {
  const { rows, page, setPage, pageSize, total, isLoading } = options;
  const [current, setCurrent] = useState<T | null>(null);
  const [pending, setPending] = useState<PendingStep | null>(null);

  useEffect(() => {
    if (!pending || isLoading || page !== pending.page || !rows) return;
    // An empty page (rows removed meanwhile) leaves the drawer on its submission.
    if (rows.length > 0) setCurrent(pending.row === 'first' ? rows[0] : rows[rows.length - 1]);
    setPending(null);
  }, [pending, isLoading, page, rows]);

  const index = current && rows ? rows.findIndex((row) => row.id === current.id) : -1;
  const isBusy = isLoading || pending !== null;
  const position = (page - 1) * pageSize + index;
  // While busy the shown rows may belong to another page, so the position only counts once the page has loaded.
  const canPrevious = index !== -1 && position > 0;
  const canNext = index !== -1 && position < total - 1;

  const step = (direction: -1 | 1) => {
    if (!rows || isBusy) return;
    const target = rows[index + direction];
    if (target) {
      setCurrent(target);
      return;
    }
    const targetPage = page + direction;
    setPending({ page: targetPage, row: direction === 1 ? 'first' : 'last' });
    setPage(targetPage);
  };

  return {
    submission: current,
    open: (row: T) => setCurrent(row),
    close: () => {
      setCurrent(null);
      setPending(null);
    },
    previous: () => step(-1),
    next: () => step(1),
    canPrevious,
    canNext,
    /** A page is loading for a step across its edge; the steps are ignored until its rows arrive. */
    isBusy,
  };
}
