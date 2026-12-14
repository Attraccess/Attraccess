import { AlertInstance, AlertingStack, SHIPPED_RULES, eventually, scaledRules } from './alerting-stack.test-fixture';

// The reset-report scenarios are split over several spec files, each with a stack of its own, so Jest runs them side
// by side. Every file starts from a fresh stack: a scenario never depends on another file's state.

export const CRASH = 'AttractapReaderCrashes';
export const POWER_ON = 'AttractapReaderPowerOnResets';
// ALERTING_REAL_TIME=1 runs the shipped 5m wait and 1m evaluation unchanged (slow, run manually).
const REAL_TIME = process.env['ALERTING_REAL_TIME'] === '1';
export const SLOW = REAL_TIME ? 8 : 1;
// 90s leaves room to observe Pending and change the reports before it fires, even when Grafana stalls.
const PENDING = REAL_TIME ? '5m' : '90s';
const INTERVAL = REAL_TIME ? '1m' : '10s';

export const reports = (reader: number, reason: string, n: number) =>
  Array.from({ length: n }, () => ({ reader, reason }));

export const hasState = (wanted: string) => (i: AlertInstance | undefined) => i?.state === wanted;

/**
 * Starts the alerting stack with the shipped rules (time-scaled to a 90s wait and 10s evaluation unless
 * ALERTING_REAL_TIME=1) before the calling spec file's tests and stops it after them. Call it in a describe body.
 */
export function useResetReportStack() {
  // The real-time waits (up to 180s x 8) are longer than the 15-minute default per-test limit.
  if (REAL_TIME) jest.setTimeout(30 * 60_000);
  let stack: AlertingStack;

  beforeAll(async () => {
    stack = await AlertingStack.start(scaledRules(SHIPPED_RULES, PENDING, INTERVAL));
    // Two metrics servers share one database; max() must see both, or the no-double-count checks prove nothing.
    await eventually(
      () => stack.targetsUp(),
      (up) => up === 2,
      60 * SLOW,
    );
  });

  afterAll(async () => {
    await stack?.stop();
  });

  const state = (name: string) => async () => (await stack.instances(name))[0] as AlertInstance | undefined;
  const notified = (alertname: string, status: string) =>
    stack.notifications.filter((n) => n.alertname === alertname && n.status === status);
  return {
    stack: () => stack,
    state,
    notified,
    // Only the two rules under test (plus anything unparsable); other shipped rules are loaded too.
    resetNotifications: () => stack.notifications.filter((n) => [CRASH, POWER_ON, 'unparsed'].includes(n.alertname)),
    // Waits until Prometheus has scraped the new counts from both targets, so a quiet check is not vacuous.
    // max() and min() across the two targets must both equal the stored count; sum() would double it.
    scraped: async (category: string, count: number) => {
      const metric = `last_over_time(attraccess_attractap_reset_reports_last_hour{job="attraccess", category="${category}"}[15s])`;
      const read = async () => [await stack.query(`max(${metric})`), await stack.query(`min(${metric})`)];
      await eventually(read, ([max, min]) => max === count && min === count, 60 * SLOW);
    },
  };
}
