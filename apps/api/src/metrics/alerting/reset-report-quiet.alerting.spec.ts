import { eventually } from './alerting-stack.test-fixture';
import { CRASH, POWER_ON, SLOW, hasState, reports, useResetReportStack } from './reset-report-alerts.test-fixture';

describe('reset-report alerts stay quiet below their thresholds (real Prometheus and Grafana)', () => {
  const { stack, state, resetNotifications, scraped } = useResetReportStack();

  it('keeps three POWERON reports quiet and never uses crash wording', async () => {
    await stack().setReports(reports(1, 'POWERON', 3));
    await scraped('power_on', 3);
    await eventually(state(POWER_ON), hasState('Normal'), 60 * SLOW);
    await eventually(state(CRASH), hasState('Normal'), 60 * SLOW);
    // Let several evaluations pass: three reports must stay quiet.
    await new Promise((resolve) => setTimeout(resolve, 40000 * SLOW));
    expect((await state(POWER_ON)())?.state).toBe('Normal');
    expect((await state(CRASH)())?.state).toBe('Normal');
    expect(resetNotifications()).toEqual([]);
  });

  it('keeps two crash and two power-on reports quiet', async () => {
    await stack().setReports([...reports(1, 'PANIC', 2), ...reports(2, 'POWERON', 2)]);
    await scraped('crash_watchdog', 2);
    await scraped('power_on', 2);
    await eventually(state(POWER_ON), hasState('Normal'), 60 * SLOW);
    await new Promise((resolve) => setTimeout(resolve, 40000 * SLOW));
    expect((await state(POWER_ON)())?.state).toBe('Normal');
    expect((await state(CRASH)())?.state).toBe('Normal');
    expect(resetNotifications()).toEqual([]);
  });
});
