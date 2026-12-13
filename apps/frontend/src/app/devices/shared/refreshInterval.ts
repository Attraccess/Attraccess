const REFRESH_MS = 15_000;
const FIRST_REFRESH_MS = 2_000;
/** The first answer and the quick ones after it. */
const QUICK_ANSWERS = 4;

/**
 * How long until a page with device values asks again. Nobody watched the devices before the page opened, so slow ones
 * answer shortly after the first request: the first refreshes come quickly.
 */
export const refreshInterval = ({ state }: { state: { dataUpdateCount: number } }): number =>
  state.dataUpdateCount < QUICK_ANSWERS ? FIRST_REFRESH_MS : REFRESH_MS;
