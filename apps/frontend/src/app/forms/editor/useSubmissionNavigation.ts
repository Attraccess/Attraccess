import { useEffect, useRef, useState } from 'react';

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
  /** The rows of `page` could not be loaded. */
  isError: boolean;
}

/** A page change waiting for its rows: the page it came from, the page to land on and which of its rows to open. */
interface PendingStep {
  from: number;
  page: number;
  row: 'first' | 'last';
}

/** The open submission and the steps through the table's rows (FormSubmissionsPanel, FormSubmissionDrawer). */
export interface SubmissionNavigation<T> {
  submission: T | null;
  open: (row: T) => void;
  close: () => void;
  previous: () => void;
  next: () => void;
  canPrevious: boolean;
  canNext: boolean;
  /** Rows are loading: the steps are ignored until they arrive. */
  isBusy: boolean;
  /** The step across a page edge that waits for its page's rows. */
  pendingStep: 'previous' | 'next' | null;
}

/**
 * The submission open in the drawer and the steps through the table's rows, across its pages. Stepping past the end
 * of a page moves the table to the next or previous page and opens its first or last row once that page has loaded.
 * A step whose page fails to load, or whose page is left meanwhile (history back), is given up; the drawer keeps its
 * submission.
 */
export function useSubmissionNavigation<T extends { id: number }>(
  options: SubmissionNavigationOptions<T>,
): SubmissionNavigation<T> {
  const { rows, page, setPage, pageSize, total, isLoading, isError } = options;
  const [current, setCurrent] = useState<T | null>(null);
  const [pending, setPending] = useState<PendingStep | null>(null);
  /** The URL has reached the pending step's page; leaving it after that gives the step up. */
  const reachedTarget = useRef(false);

  useEffect(() => {
    if (!pending) return;
    if (page !== pending.page) {
      // Still on the page it came from until the URL changes; anywhere else, the step is void.
      if (page !== pending.from || reachedTarget.current) setPending(null);
      return;
    }
    reachedTarget.current = true;
    if (isLoading) return;
    // An empty page (rows removed meanwhile) leaves the drawer on its submission.
    if (rows && rows.length > 0) setCurrent(pending.row === 'first' ? rows[0] : rows[rows.length - 1]);
    if (rows || isError) setPending(null);
  }, [pending, isLoading, isError, page, rows]);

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
    reachedTarget.current = false;
    setPending({ from: page, page: targetPage, row: direction === 1 ? 'first' : 'last' });
    setPage(targetPage);
  };

  return {
    submission: current,
    // The rows shown while another page loads are those of the page left: none of them is opened then.
    open: (row: T) => {
      if (!isLoading) setCurrent(row);
    },
    close: () => {
      setCurrent(null);
      setPending(null);
    },
    previous: () => step(-1),
    next: () => step(1),
    canPrevious,
    canNext,
    isBusy,
    pendingStep: pending === null ? null : pending.row === 'first' ? 'next' : 'previous',
  };
}
