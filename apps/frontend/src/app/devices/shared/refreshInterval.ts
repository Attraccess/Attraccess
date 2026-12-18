import type { QueryStatus } from '@tanstack/react-query';

const REFRESH_MS = 15_000;
const FIRST_REFRESH_MS = 2_000;
/** The first answer and the quick ones after it. */
const QUICK_ANSWERS = 4;

/**
 * How long until a page with device values asks again. Nobody watched the devices before the page opened, so slow ones
 * answer shortly after the first request: the first refreshes come quickly. Nothing is asked again after a first load
 * that failed: a new request would show the loading state again every few seconds and hide the error; the retry
 * button of the page asks instead.
 */
export const refreshInterval = ({
  state,
}: {
  state: { dataUpdateCount: number; status?: QueryStatus; data?: unknown };
}): number | false => {
  if (state.status === 'error' && state.data === undefined) return false;
  return state.dataUpdateCount < QUICK_ANSWERS ? FIRST_REFRESH_MS : REFRESH_MS;
};
