import { eventually } from './alerting-stack.test-fixture';
import { CRASH, SLOW, hasState, reports, useResetReportStack } from './reset-report-alerts.test-fixture';

describe('reset-report alerts while Pending (real Prometheus and Grafana)', () => {
  const { stack, state, notified } = useResetReportStack();

  it('keeps the same wait when readers change while Pending', async () => {
    await stack().setReports([...reports(1, 'PANIC', 2), ...reports(2, 'TASK_WDT', 2)]);
    const before = await eventually(state(CRASH), hasState('Pending'), 60 * SLOW);
    await stack().setReports([...reports(3, 'WDT', 2), ...reports(1, 'PANIC', 2)]);
    const after = await eventually(state(CRASH), (i) => !!i?.description.includes('Gate (#3): WDT x2'), 60 * SLOW);
    expect(after?.state).toBe('Pending');
    expect(after?.activeAt).toBe(before?.activeAt);

    // Leave a quiet state, so the next scenario starts its own wait instead of inheriting this one.
    await stack().setReports([]);
    await eventually(state(CRASH), hasState('Normal'), 60 * SLOW);
  });

  it('cancels a Pending wait at three and starts a fresh wait on return to four', async () => {
    await stack().setReports(reports(1, 'PANIC', 4));
    const first = await eventually(
      state(CRASH),
      (i) => i?.state === 'Pending' && i.description.includes('Door (#1): PANIC x4'),
      60 * SLOW,
    );
    await stack().setReports(reports(1, 'PANIC', 3));
    await eventually(state(CRASH), hasState('Normal'), 60 * SLOW);
    expect(notified(CRASH, 'firing')).toHaveLength(0);
    expect(notified(CRASH, 'resolved')).toHaveLength(0);

    await stack().setReports(reports(1, 'PANIC', 4));
    const second = await eventually(state(CRASH), hasState('Pending'), 60 * SLOW);
    expect(Date.parse(second?.activeAt ?? '')).toBeGreaterThan(Date.parse(first?.activeAt ?? ''));
    expect(notified(CRASH, 'firing')).toHaveLength(0);

    // Leave a quiet state for the following scenarios.
    await stack().setReports([]);
    await eventually(state(CRASH), hasState('Normal'), 60 * SLOW);
  });
});
